package com.samedesk.backend.common.ratelimit;

/** Counts requests per key in fixed windows. In memory ({@link FixedWindowRateLimiter}) or shared ({@link RedisRateLimiter}). */
public interface RateLimiter {

    /**
     * Counts one request for {@code key}.
     *
     * @return 0 when the request is allowed, otherwise the seconds until the window resets (at least 1)
     */
    long tryAcquire(String key, int limit);
}
