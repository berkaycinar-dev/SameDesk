package com.samedesk.backend.common.ratelimit;

import com.samedesk.backend.common.error.RateLimitedException;
import com.samedesk.backend.common.observability.SecurityMetrics;

/**
 * Limits login attempts (and password confirmations) per email, in two steps, before the email is looked up: a
 * registered and an unknown email get exactly the same answer and timing.
 * <ul>
 *   <li>Per email and IP ({@code login-per-email}): a guesser from one address is stopped quickly, and someone
 *       who types wrong passwords on purpose to lock another person out only locks themselves out (rapor 2, 1.7).
 *       An attempt over this limit does not count towards the next one.</li>
 *   <li>Per email from all IPs ({@code login-per-email-all-ips}, wider): guessing one account's password from
 *       many addresses stays slow. Locking an owner out now takes that many attempts from several addresses.</li>
 * </ul>
 */
public class LoginAttemptLimiter {

    private final boolean enabled;
    private final int limit;
    private final int allIpsLimit;
    private final RateLimiter limiter;
    private final SecurityMetrics metrics;
    private final RateLimitProperties props;

    public LoginAttemptLimiter(RateLimitProperties props, RateLimiter limiter) {
        this(props, limiter, SecurityMetrics.noop());
    }

    public LoginAttemptLimiter(RateLimitProperties props, RateLimiter limiter, SecurityMetrics metrics) {
        this.enabled = props.enabled() && props.loginPerEmail() > 0;
        this.limit = props.loginPerEmail();
        this.allIpsLimit = Math.max(props.loginPerEmailAllIps(), props.loginPerEmail());
        this.limiter = limiter;
        this.metrics = metrics;
        this.props = props;
    }

    /**
     * Counts one login attempt for {@code normalizedEmail} from the IP of the current request.
     *
     * @throws RateLimitedException when the email is over a limit (HTTP 429 RATE_LIMITED)
     */
    public void check(String normalizedEmail) {
        check(normalizedEmail, ClientIp.ofCurrentRequest(props));
    }

    /** Same with the IP given (null = unknown, all such attempts share one counter). */
    public void check(String normalizedEmail, String ip) {
        if (!enabled) {
            return;
        }
        long retryAfter = limiter.tryAcquire(normalizedEmail + "|" + (ip == null ? "-" : ip), limit);
        if (retryAfter == 0) {
            retryAfter = limiter.tryAcquire(normalizedEmail, allIpsLimit);
        }
        if (retryAfter > 0) {
            metrics.rateLimitedByLoginEmail();
            throw new RateLimitedException(retryAfter);
        }
    }
}
