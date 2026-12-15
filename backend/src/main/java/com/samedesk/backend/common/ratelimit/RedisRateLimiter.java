package com.samedesk.backend.common.ratelimit;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.util.Base64;

/**
 * Fixed windows counted in Redis, so every app instance shares one count and a restart does not reset it (R10/R31).
 * Windows are aligned to the clock (window = epoch second / length), the same on every instance. Keys are hashed:
 * an e-mail address or IP never reaches Redis in clear text.
 * <p>
 * While Redis cannot answer, requests are counted by {@code fallback} in memory: limits then hold per instance, as
 * before, instead of being lifted or blocking everyone.
 */
public class RedisRateLimiter implements RateLimiter {

    static final String PREFIX = "samedesk:rl:";

    private final RedisCounterStore store;
    private final String scope;
    private final long windowSeconds;
    private final Clock clock;
    private final RateLimiter fallback;

    public RedisRateLimiter(RedisCounterStore store, String scope, long windowSeconds, Clock clock,
                            RateLimiter fallback) {
        this.store = store;
        this.scope = scope;
        this.windowSeconds = Math.max(1, windowSeconds);
        this.clock = clock;
        this.fallback = fallback;
    }

    @Override
    public long tryAcquire(String key, int limit) {
        long now = clock.instant().getEpochSecond();
        long window = now / windowSeconds;
        long count;
        try {
            // A little longer than the window, so clocks a second apart still see the same counter.
            count = store.increment(PREFIX + scope + ":" + window + ":" + hash(key), windowSeconds + 5);
        } catch (RedisCounterStore.UnavailableException e) {
            return fallback.tryAcquire(key, limit);
        }
        if (count <= limit) {
            return 0;
        }
        return Math.max(1, (window + 1) * windowSeconds - now);
    }

    static String hash(String key) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest).substring(0, 22);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
