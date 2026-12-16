package com.samedesk.backend.common.ratelimit;

import com.samedesk.backend.common.observability.SecurityMetrics;
import com.samedesk.backend.common.web.RequestPaths;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.util.AntPathMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Two limits, both answering 429 with code RATE_LIMITED and a Retry-After header when exceeded.
 * <ul>
 *   <li>Per client IP, for the POST paths in {@code app.rate-limit.limits}: the public auth endpoints, both ways
 *       of joining with an invite code, the GitHub link calls and the public webhook. Slows down password and
 *       invite-code guessing and mass sign-ups.</li>
 *   <li>Per client IP, for the few GET paths in {@code app.rate-limit.read-limits}: the public username check, so
 *       it cannot be used to list taken names quickly, and the invite link preview, so codes cannot be guessed. HEAD
 *       counts too: Spring answers it with the GET handler.</li>
 *   <li>Per signed-in user, for every writing request (POST, PUT, PATCH, DELETE) anywhere: one account or bot
 *       cannot flood the database. Reads are not counted. Needs the security chain to have run first, which
 *       is why this filter is registered last.</li>
 * </ul>
 * Paths are compared decoded ({@link RequestPaths}), so another spelling of a path meets the same limit.
 * Login has a third, per-email limit in {@link LoginAttemptLimiter}.
 */
public class AuthRateLimitFilter extends OncePerRequestFilter {

    private static final Set<String> READ_METHODS = Set.of("GET", "HEAD", "OPTIONS", "TRACE");

    private final RateLimitProperties props;
    private final RateLimiter limiter;
    private final SecurityMetrics metrics;
    private final AntPathMatcher matcher = new AntPathMatcher();
    /** Paths with a wildcard, checked after the exact ones. */
    private final List<String> patterns;
    /** The same for the GET paths of {@code app.rate-limit.read-limits}. */
    private final List<String> readPatterns;

    public AuthRateLimitFilter(RateLimitProperties props, RateLimiter limiter) {
        this(props, limiter, SecurityMetrics.noop());
    }

    public AuthRateLimitFilter(RateLimitProperties props, RateLimiter limiter, SecurityMetrics metrics) {
        this.props = props;
        this.limiter = limiter;
        this.metrics = metrics;
        this.patterns = wildcards(props.limits().keySet());
        this.readPatterns = wildcards(props.readLimits().keySet());
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !props.enabled()
                || (READ_METHODS.contains(request.getMethod()) && !isLimitedRead(request));
    }

    /** A GET (or HEAD) of a path in {@code app.rate-limit.read-limits} (the path itself or its wildcard pattern). */
    private boolean isLimitedRead(HttpServletRequest request) {
        return readRuleFor(request) != null;
    }

    private String readRuleFor(HttpServletRequest request) {
        boolean read = "GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod());
        return read ? ruleFor(RequestPaths.of(request), props.readLimits(), readPatterns) : null;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long retryAfter = 0;
        String path = RequestPaths.of(request);
        String rule = "POST".equals(request.getMethod()) ? ruleFor(path, props.limits(), patterns) : null;
        String readRule = rule == null ? readRuleFor(request) : null;
        if (rule != null) {
            retryAfter = limiter.tryAcquire(rule + "|" + clientIp(request), props.limits().get(rule));
        } else if (readRule != null) {
            // keyed by the rule, so every invite code shares one counter per IP
            retryAfter = limiter.tryAcquire("GET " + readRule + "|" + clientIp(request), props.readLimits().get(readRule));
        }
        boolean write = !READ_METHODS.contains(request.getMethod());
        boolean ipLimited = retryAfter > 0;
        if (retryAfter == 0 && write && props.userWrites() > 0) {
            String user = signedInUser();
            if (user != null) {
                retryAfter = limiter.tryAcquire("user|" + user, props.userWrites());
            }
        }
        if (retryAfter == 0) {
            chain.doFilter(request, response);
            return;
        }
        if (ipLimited) {
            metrics.rateLimitedByIp();
        } else {
            metrics.rateLimitedByUser();
        }
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(retryAfter));
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"type\":\"about:blank\",\"title\":\"Too many requests\",\"status\":429,"
                + "\"detail\":\"Too many requests. Try again in " + retryAfter + " seconds.\","
                + "\"code\":\"RATE_LIMITED\"}");
    }

    /** The key of the limit that covers this path (the path itself or its wildcard pattern), or null. */
    private String ruleFor(String path, Map<String, Integer> limits, List<String> wildcards) {
        if (limits.containsKey(path)) {
            return path;
        }
        return wildcards.stream().filter(p -> matcher.match(p, path)).findFirst().orElse(null);
    }

    private static List<String> wildcards(Set<String> paths) {
        return paths.stream().filter(p -> p.contains("*")).sorted().toList();
    }

    /** The user id of a valid access token, or null for an anonymous request. */
    private static String signedInUser() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth instanceof JwtAuthenticationToken jwt && auth.isAuthenticated() ? jwt.getToken().getSubject() : null;
    }

    /**
     * The caller's IP. With no header configured: the TCP peer. Behind a proxy: the address
     * {@code trustedProxies} places from the right of the configured header (Render: the second from the right).
     * Proxies append to X-Forwarded-For, so everything to the left of that came from the client and
     * may be fake; it is never read. A header with fewer entries than trusted proxies did not pass
     * through them, so the TCP peer is used.
     */
    String clientIp(HttpServletRequest request) {
        String header = props.clientIpHeader();
        if (header == null || header.isBlank()) {
            return request.getRemoteAddr();
        }
        // Several header lines count as one comma-separated list, in order.
        List<String> hops = new ArrayList<>();
        for (Enumeration<String> values = request.getHeaders(header); values != null && values.hasMoreElements(); ) {
            for (String part : values.nextElement().split(",")) {
                hops.add(part.trim());
            }
        }
        int index = hops.size() - props.trustedProxies();
        if (index < 0 || hops.get(index).isEmpty()) {
            return request.getRemoteAddr();
        }
        return hops.get(index);
    }
}
