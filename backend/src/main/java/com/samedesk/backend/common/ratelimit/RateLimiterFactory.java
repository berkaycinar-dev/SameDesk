package com.samedesk.backend.common.ratelimit;

import java.time.Clock;

/**
 * Makes the rate limiters of the app: shared in Redis when {@code app.redis.url} (REDIS_URL) is set, each with an
 * in-memory fallback; in memory only otherwise (one instance, the old behaviour).
 */
public class RateLimiterFactory {

    private final RedisCounterStore redis;
    private final Clock clock;

    /** @param redis null = in memory only */
    public RateLimiterFactory(RedisCounterStore redis, Clock clock) {
        this.redis = redis;
        this.clock = clock;
    }

    /** @param scope names the counters in Redis (two limiters with the same key must not share a counter) */
    public RateLimiter create(String scope, long windowSeconds) {
        FixedWindowRateLimiter memory = new FixedWindowRateLimiter(clock, windowSeconds);
        return redis == null ? memory : new RedisRateLimiter(redis, scope, windowSeconds, clock, memory);
    }

    public boolean shared() {
        return redis != null;
    }
}
