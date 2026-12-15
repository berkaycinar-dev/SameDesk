package com.samedesk.backend.common.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.ServerSocket;
import java.time.Clock;
import java.time.Duration;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * The limiter against a real Redis 7.4 (the version of docker-compose.yml): two app instances share one count, and an
 * unreachable Redis falls back to memory without slowing every request.
 */
@EnabledIfDockerAvailable
class RedisRateLimitContainerTest {

    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:7.4.12-bookworm").withExposedPorts(6379);
    private static RedisCounterStore first;
    private static RedisCounterStore second;

    @BeforeAll
    static void start() {
        REDIS.start();
        String url = "redis://" + REDIS.getHost() + ":" + REDIS.getMappedPort(6379);
        first = new RedisCounterStore(url, Duration.ofMillis(500), Duration.ofSeconds(10), Clock.systemUTC());
        second = new RedisCounterStore(url, Duration.ofMillis(500), Duration.ofSeconds(10), Clock.systemUTC());
    }

    @AfterAll
    static void stop() {
        first.close();
        second.close();
        REDIS.stop();
    }

    @Test
    void twoInstancesShareOneCount() {
        Clock clock = Clock.systemUTC();
        RateLimiter a = new RedisRateLimiter(first, "test-shared", 3600, clock, new FixedWindowRateLimiter(clock, 3600));
        RateLimiter b = new RedisRateLimiter(second, "test-shared", 3600, clock, new FixedWindowRateLimiter(clock, 3600));

        assertThat(a.tryAcquire("1.2.3.4", 3)).isZero();
        assertThat(b.tryAcquire("1.2.3.4", 3)).isZero();
        assertThat(a.tryAcquire("1.2.3.4", 3)).isZero();
        assertThat(b.tryAcquire("1.2.3.4", 3)).as("fourth request, on the other instance").isPositive();
        assertThat(a.tryAcquire("5.6.7.8", 3)).as("another key has its own count").isZero();
    }

    @Test
    void countersExpireWithTheirWindow() throws Exception {
        Clock clock = Clock.systemUTC();
        new RedisRateLimiter(first, "test-ttl", 60, clock, new FixedWindowRateLimiter(clock, 60)).tryAcquire("k", 5);

        String out = REDIS.execInContainer("sh", "-c",
                "redis-cli --scan --pattern 'samedesk:rl:test-ttl:*' | head -1 | xargs redis-cli ttl").getStdout().trim();
        assertThat(Long.parseLong(out)).isBetween(1L, 65L);
    }

    @Test
    void unreachableRedisFallsBackToMemoryAndFailsFast() throws Exception {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        Clock clock = Clock.systemUTC();
        try (RedisCounterStore nowhere = new RedisCounterStore("redis://127.0.0.1:" + closedPort,
                Duration.ofMillis(200), Duration.ofSeconds(30), clock)) {
            RateLimiter limiter = new RedisRateLimiter(nowhere, "test-down", 60, clock, new FixedWindowRateLimiter(clock, 60));

            assertThat(limiter.tryAcquire("k", 1)).isZero();
            long started = System.nanoTime();
            assertThat(limiter.tryAcquire("k", 1)).as("limit still holds in memory").isPositive();
            for (int i = 0; i < 50; i++) {
                limiter.tryAcquire("other" + i, 1);
            }
            // Marked down after the first failure: later requests do not wait for Redis at all.
            assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofMillis(500));
        }
    }
}
