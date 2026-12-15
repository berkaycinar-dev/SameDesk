package com.samedesk.backend.common.ratelimit;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.common.error.RateLimitedException;
import java.util.Map;
import org.junit.jupiter.api.Test;

class LoginAttemptLimiterTest {

    private final FixedWindowRateLimiterTest.MovableClock clock = new FixedWindowRateLimiterTest.MovableClock();

    private LoginAttemptLimiter limiter(boolean enabled, int perEmail) {
        RateLimitProperties props = new RateLimitProperties(enabled, 60, "", 1, Map.of(), perEmail, 900, 0);
        return new LoginAttemptLimiter(props, new FixedWindowRateLimiter(clock, props.loginPerEmailWindowSeconds()));
    }

    @Test
    void blocksAfterLimitUntilWindowEnds() {
        LoginAttemptLimiter limiter = limiter(true, 2);
        limiter.check("ada@example.com");
        limiter.check("ada@example.com");

        assertThatThrownBy(() -> limiter.check("ada@example.com")).isInstanceOf(RateLimitedException.class);
        assertThatCode(() -> limiter.check("bob@example.com")).doesNotThrowAnyException();

        clock.advanceSeconds(900);
        assertThatCode(() -> limiter.check("ada@example.com")).doesNotThrowAnyException();
    }

    @Test
    void offWhenDisabledOrZero() {
        for (LoginAttemptLimiter limiter : new LoginAttemptLimiter[] {limiter(false, 2), limiter(true, 0)}) {
            for (int i = 0; i < 5; i++) {
                assertThatCode(() -> limiter.check("ada@example.com")).doesNotThrowAnyException();
            }
        }
    }
}
