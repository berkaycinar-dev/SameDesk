package com.samedesk.backend.admin;

import com.samedesk.backend.auth.JwtConfig;
import com.samedesk.backend.common.web.RequestPaths;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * The only door to /api/v1/admin. Runs after sign-in and the rate limits, before any controller, and refuses by
 * default, so an endpoint added later is closed without doing anything:
 * <ul>
 *   <li>Not a panel member (or the panel has no key): the very answer an address that does not exist gets, whatever the
 *       method or body.</li>
 *   <li>No open panel session: 403 ADMIN_CODE_REQUIRED, except for {@link #WITHOUT_SESSION}.</li>
 *   <li>A viewer: 403 ADMIN_ONLY for everything that is not a read.</li>
 * </ul>
 * Controllers get the caller as the request attribute {@link #CALLER}; without this filter they answer 400.
 */
class AdminGateFilter extends OncePerRequestFilter {

    static final String PREFIX = "/api/v1/admin";
    static final String CALLER = "samedesk.admin.caller";
    /** The panel session's token; in a header of its own, never in the address. */
    static final String TOKEN_HEADER = "X-Panel-Session";
    /** The second step itself. */
    private static final Set<String> WITHOUT_SESSION = Set.of(PREFIX + "/session", PREFIX + "/pairing",
            PREFIX + "/pairing/confirm");

    private final AdminAccessService access;
    private final HandlerExceptionResolver errors;

    AdminGateFilter(AdminAccessService access, HandlerExceptionResolver errors) {
        this.access = access;
        this.errors = errors;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = RequestPaths.of(request);
        return !path.equals(PREFIX) && !path.startsWith(PREFIX + "/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        AdminCaller caller = caller(request);
        if (caller == null) {
            String uri = request.getRequestURI();
            refuse(request, response, new NoResourceFoundException(HttpMethod.valueOf(request.getMethod()), uri,
                    uri.startsWith("/") ? uri.substring(1) : uri));
            return;
        }
        boolean second = WITHOUT_SESSION.contains(RequestPaths.of(request));
        if (!second && !caller.open()) {
            refuse(request, response, AdminErrors.codeRequired());
            return;
        }
        boolean read = "GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod());
        if (!second && !read && caller.role() != AdminRole.ADMIN) {
            refuse(request, response, AdminErrors.adminOnly());
            return;
        }
        request.setAttribute(CALLER, caller);
        chain.doFilter(request, response);
    }

    private AdminCaller caller(HttpServletRequest request) {
        if (!(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken auth)) {
            return null;
        }
        Jwt jwt = auth.getToken();
        return access.caller(UUID.fromString(jwt.getSubject()), JwtConfig.sessionId(jwt),
                request.getHeader(TOKEN_HEADER)).orElse(null);
    }

    private void refuse(HttpServletRequest request, HttpServletResponse response, Exception e) {
        if (errors.resolveException(request, response, null, e) == null) {
            response.setStatus(HttpServletResponse.SC_NOT_FOUND);
        }
    }
}
