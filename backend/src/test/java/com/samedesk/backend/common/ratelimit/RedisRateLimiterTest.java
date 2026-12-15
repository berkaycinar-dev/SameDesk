package com.samedesk.backend.common.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Unit test: the Redis store is a mock. Windows, retry time, hashed keys and the in-memory fallback. */
class RedisRateLimiterTest {

    private final FixedWindowRateLimiterTest.MovableClock clock = new FixedWindowRateLimiterTest.MovableClock();
    private final RedisCounterStore store = mock(RedisCounterStore.class);
    private final RedisRateLimiter limiter =
            new RedisRateLimiter(store, "http", 60, clock, new FixedWindowRateLimiter(clock, 60));

    @Test
    void allowsUpToTheLimitThenTellsWhenTheAlignedWindowEnds() {
        clock.advanceSeconds(15); // 10:00:15, window 10:00:00-10:01:00
        when(store.increment(anyString(), anyLong())).thenReturn(1L, 2L, 3L);

        assertThat(limiter.tryAcquire("1.2.3.4", 2)).isZero();
        assertThat(limiter.tryAcquire("1.2.3.4", 2)).isZero();
        assertThat(limiter.tryAcquire("1.2.3.4", 2)).isEqualTo(45);
    }

    @Test
    void keyIsScopedPerWindowHashedAndExpiresAfterTheWindow() {
        when(store.increment(anyString(), anyLong())).thenReturn(1L);

        limiter.tryAcquire("someone@example.test", 5);

        ArgumentCaptor<String> key = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Long> ttl = ArgumentCaptor.forClass(Long.class);
        verify(store).increment(key.capture(), ttl.capture());
        long window = clock.instant().getEpochSecond() / 60;
        assertThat(key.getValue()).startsWith("samedesk:rl:http:" + window + ":")
                .doesNotContain("someone").doesNotContain("example");
        assertThat(ttl.getValue()).isEqualTo(65);
    }

    @Test
    void whileRedisIsDownRequestsAreCountedInMemory() {
        when(store.increment(startsWith(RedisRateLimiter.PREFIX), anyLong()))
                .thenThrow(new RedisCounterStore.UnavailableException("down", null));

        assertThat(limiter.tryAcquire("1.2.3.4", 2)).isZero();
        assertThat(limiter.tryAcquire("1.2.3.4", 2)).isZero();
        assertThat(limiter.tryAcquire("1.2.3.4", 2)).isPositive(); // the limit still holds, per instance
    }

    @Test
    void sameInputHashesTheSameAndDifferentInputDifferently() {
        assertThat(RedisRateLimiter.hash("a")).isEqualTo(RedisRateLimiter.hash("a")).isNotEqualTo(RedisRateLimiter.hash("b"));
    }

    @Test
    void factoryWithoutRedisMakesInMemoryLimiters() {
        RateLimiterFactory memory = new RateLimiterFactory(null, clock);

        assertThat(memory.shared()).isFalse();
        assertThat(memory.create("http", 60)).isInstanceOf(FixedWindowRateLimiter.class);
        assertThat(new RateLimiterFactory(store, clock).create("http", 60)).isInstanceOf(RedisRateLimiter.class);
    }
}
