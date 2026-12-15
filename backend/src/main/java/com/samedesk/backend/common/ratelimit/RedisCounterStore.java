package com.samedesk.backend.common.ratelimit;

import io.lettuce.core.ClientOptions;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisURI;
import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.TimeoutOptions;
import io.lettuce.core.api.StatefulRedisConnection;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Window counters in Redis, shared by every app instance (R10/R31). One atomic step per request: INCR, and on the
 * first count of a window EXPIRE, so a counter disappears by itself after its window.
 * <p>
 * Built to fail fast: commands time out after {@code timeout}, nothing is queued while disconnected, and after a
 * failure Redis is not asked again for {@code retryAfter} (callers then count in memory, {@link RedisRateLimiter}).
 * The connection is opened on first use and reopened after a failure, so the app starts and runs without Redis.
 */
public class RedisCounterStore implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(RedisCounterStore.class);
    private static final String INCREMENT = """
            local c = redis.call('INCR', KEYS[1])
            if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
            return c
            """;

    /** Thrown when Redis cannot answer now; the caller counts elsewhere. */
    public static class UnavailableException extends RuntimeException {
        UnavailableException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private final RedisClient client;
    private final Duration retryAfter;
    private final Clock clock;
    private volatile StatefulRedisConnection<String, String> connection;
    private volatile Instant downUntil = Instant.MIN;
    private volatile boolean down;

    public RedisCounterStore(String url, Duration timeout, Duration retryAfter, Clock clock) {
        RedisURI uri = RedisURI.create(url);
        uri.setTimeout(timeout);
        this.client = RedisClient.create(uri);
        this.client.setOptions(ClientOptions.builder()
                .autoReconnect(true)
                .disconnectedBehavior(ClientOptions.DisconnectedBehavior.REJECT_COMMANDS)
                .timeoutOptions(TimeoutOptions.enabled(timeout))
                .build());
        this.retryAfter = retryAfter;
        this.clock = clock;
    }

    /**
     * Adds one to the counter and returns the new value. A new counter expires after {@code ttlSeconds}.
     *
     * @throws UnavailableException when Redis is down, slow or was down a moment ago
     */
    public long increment(String key, long ttlSeconds) {
        if (down && clock.instant().isBefore(downUntil)) {
            throw new UnavailableException("redis marked down", null);
        }
        try {
            Long value = connection().sync().eval(INCREMENT, ScriptOutputType.INTEGER, new String[] {key},
                    Long.toString(ttlSeconds));
            if (down) {
                down = false;
                log.info("[rate-limit] redis reachable again; limits are shared");
            }
            return value == null ? 0 : value;
        } catch (RuntimeException e) {
            if (!down) {
                log.warn("[rate-limit] redis unreachable, counting in memory for now: {}", e.getClass().getSimpleName());
            }
            down = true;
            downUntil = clock.instant().plus(retryAfter);
            throw new UnavailableException("redis unavailable", e);
        }
    }

    private StatefulRedisConnection<String, String> connection() {
        StatefulRedisConnection<String, String> c = connection;
        if (c == null || !c.isOpen()) {
            synchronized (this) {
                c = connection;
                if (c == null || !c.isOpen()) {
                    c = client.connect();
                    connection = c;
                }
            }
        }
        return c;
    }

    @Override
    public void close() {
        StatefulRedisConnection<String, String> c = connection;
        if (c != null) {
            c.close();
        }
        client.shutdown(Duration.ZERO, Duration.ofSeconds(2));
    }
}
