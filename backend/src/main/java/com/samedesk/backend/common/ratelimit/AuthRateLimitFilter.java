package com.samedesk.backend.common.ratelimit;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Limits POST requests to the public auth endpoints (login, register, refresh, logout) and to
 * invite-code joins, per client IP. Slows down password and invite-code guessing and mass sign-ups.
 * Login has a second, per-email limit in {@link LoginAttemptLimiter}. Over the limit the answer is 429 with code RATE_LIMITED and a Retry-After header.
 */
public class AuthRateLimitFilter extends OncePerRequestFilter {

    private final RateLimitProperties props;
    private final FixedWindowRateLimiter limiter;

    public AuthRateLimitFilter(RateLimitProperties props, FixedWindowRateLimiter limiter) {
        this.props = props;
        this.limiter = limiter;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !props.enabled()
                || !"POST".equals(request.getMethod())
                || !props.limits().containsKey(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        long retryAfter = limiter.tryAcquire(path + "|" + clientIp(request), props.limits().get(path));
        if (retryAfter == 0) {
            chain.doFilter(request, response);
            return;
        }
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(retryAfter));
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"type\":\"about:blank\",\"title\":\"Too many requests\",\"status\":429,"
                + "\"detail\":\"Too many requests. Try again in " + retryAfter + " seconds.\","
                + "\"code\":\"RATE_LIMITED\"}");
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
