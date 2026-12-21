package com.samedesk.backend.common.ratelimit;

import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

/**
 * Settings under {@code app.rate-limit} in application.yml.
 *
 * @param enabled                    false turns every limit off (per IP and per email)
 * @param windowSeconds              length of one counting window for the per-IP limits
 * @param clientIpHeader             header with the caller's IP behind a proxy; blank = TCP peer address
 * @param trustedProxies             how many addresses at the end of {@code clientIpHeader} were added by
 *                                   proxies we trust (Render: 2, Cloudflare and Render's balancer). The client
 *                                   IP is the one that many places from the right; anything to its left came
 *                                   from the client and is ignored
 * @param limits                     request path -> allowed POST requests per client IP per window. A path may
 *                                   hold a * for one segment (rooms, then *, then join); all such paths share
 *                                   one counter, so changing the room id does not reset it
 * @param loginPerEmail              allowed login attempts per email per {@code loginPerEmailWindowSeconds},
 *                                   whatever the IP; 0 or less = no per-email limit
 * @param loginPerEmailWindowSeconds length of one counting window for the per-email login limit
 * @param userWrites                 allowed writing requests (POST, PUT, PATCH, DELETE) per signed-in user per
 *                                   {@code windowSeconds}, whatever the IP; 0 or less = no per-user limit
 * @param readLimits                 request path -> allowed GET requests per client IP per window, for the few
 *                                   reads worth limiting (the public username check, the invite link preview);
 *                                   a path may hold a * for one segment, all such paths share one counter
 * @param loginPerEmailAllIps        login attempts per email per {@code loginPerEmailWindowSeconds} from all IPs
 *                                   together; {@code loginPerEmail} counts per email and IP. Someone typing
 *                                   wrong passwords on purpose locks only their own address out, not the
 *                                   owner; guessing from many addresses still stops here. 0 or less = ten
 *                                   times {@code loginPerEmail}
 * @param userReads                  allowed reads (GET, HEAD) per signed-in user per {@code windowSeconds}, all
 *                                   endpoints together, whatever the IP; 0 or less = no per-user read limit
 */
@ConfigurationProperties(prefix = "app.rate-limit")
public record RateLimitProperties(
        boolean enabled,
        long windowSeconds,
        String clientIpHeader,
        int trustedProxies,
        Map<String, Integer> limits,
        int loginPerEmail,
        long loginPerEmailWindowSeconds,
        int userWrites,
        Map<String, Integer> readLimits,
        int loginPerEmailAllIps,
        int userReads) {

    @ConstructorBinding
    public RateLimitProperties {
        limits = limits == null ? Map.of() : Map.copyOf(limits);
        readLimits = readLimits == null ? Map.of() : Map.copyOf(readLimits);
        if (windowSeconds <= 0) {
            windowSeconds = 60;
        }
        if (trustedProxies < 1) {
            trustedProxies = 1;
        }
        if (loginPerEmailWindowSeconds <= 0) {
            loginPerEmailWindowSeconds = 900;
        }
        if (loginPerEmailAllIps <= 0) {
            loginPerEmailAllIps = loginPerEmail * 10;
        }
    }

    /** Without read limits (tests and callers that only need the POST limits). */
    public RateLimitProperties(boolean enabled, long windowSeconds, String clientIpHeader, int trustedProxies,
                               Map<String, Integer> limits, int loginPerEmail, long loginPerEmailWindowSeconds,
                               int userWrites) {
        this(enabled, windowSeconds, clientIpHeader, trustedProxies, limits, loginPerEmail, loginPerEmailWindowSeconds,
                userWrites, Map.of(), 0, 0);
    }
}
