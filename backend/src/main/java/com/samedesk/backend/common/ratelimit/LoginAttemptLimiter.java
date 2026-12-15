package com.samedesk.backend.common.ratelimit;

import com.samedesk.backend.common.error.RateLimitedException;
import com.samedesk.backend.common.observability.SecurityMetrics;

/**
 * Limits login attempts per email, independent of the caller's IP, so password guessing against one
 * account stays slow even when it comes from many addresses. Every attempt counts, before the email
 * is looked up: a registered and an unknown email get exactly the same answer and timing.
 */
public class LoginAttemptLimiter {

    private final boolean enabled;
    private final int limit;
    private final FixedWindowRateLimiter limiter;
    private final SecurityMetrics metrics;

    public LoginAttemptLimiter(RateLimitProperties props, FixedWindowRateLimiter limiter) {
        this(props, limiter, SecurityMetrics.noop());
    }

    public LoginAttemptLimiter(RateLimitProperties props, FixedWindowRateLimiter limiter, SecurityMetrics metrics) {
        this.enabled = props.enabled() && props.loginPerEmail() > 0;
        this.limit = props.loginPerEmail();
        this.limiter = limiter;
        this.metrics = metrics;
    }

    /**
     * Counts one login attempt for {@code normalizedEmail}.
     *
     * @throws RateLimitedException when the email is over its limit (HTTP 429 RATE_LIMITED)
     */
    public void check(String normalizedEmail) {
        if (!enabled) {
            return;
        }
        long retryAfter = limiter.tryAcquire(normalizedEmail, limit);
        if (retryAfter > 0) {
            metrics.rateLimitedByLoginEmail();
            throw new RateLimitedException(retryAfter);
        }
    }
}
