package com.samedesk.backend.common.ratelimit;

import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** The caller's IP as the rate limits see it (shared by {@link AuthRateLimitFilter} and {@link LoginAttemptLimiter}). */
final class ClientIp {

    private ClientIp() {
    }

    /**
     * With no header configured: the TCP peer. Behind a proxy: the address {@code trustedProxies} places from the
     * right of the configured header (Render: the second from the right). Proxies append to X-Forwarded-For, so
     * everything to the left of that came from the client and may be fake; it is never read. A header with fewer
     * entries than trusted proxies did not pass through them, so the TCP peer is used.
     */
    static String of(HttpServletRequest request, RateLimitProperties props) {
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

    /** The IP of the request this thread is serving, or null outside a request. */
    static String ofCurrentRequest(RateLimitProperties props) {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        return attributes instanceof ServletRequestAttributes servlet ? of(servlet.getRequest(), props) : null;
    }
}
