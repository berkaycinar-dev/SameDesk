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

        // outside a request every attempt has the same (unknown) address
        assertThatThrownBy(() -> limiter.check("ada@example.com")).isInstanceOf(RateLimitedException.class);
        assertThatCode(() -> limiter.check("bob@example.com")).doesNotThrowAnyException();

        clock.advanceSeconds(900);
        assertThatCode(() -> limiter.check("ada@example.com")).doesNotThrowAnyException();
    }

    @Test
    void wrongPasswordsFromOneAddressDoNotLockTheOwnerOut() {
        LoginAttemptLimiter limiter = limiter(true, 2);
        for (int i = 0; i < 2; i++) {
            limiter.check("ada@example.com", "6.6.6.6");
        }
        assertThatThrownBy(() -> limiter.check("ada@example.com", "6.6.6.6")).isInstanceOf(RateLimitedException.class);
        // the attacker keeps trying: refused attempts do not use up the owner's share
        for (int i = 0; i < 50; i++) {
            assertThatThrownBy(() -> limiter.check("ada@example.com", "6.6.6.6")).isInstanceOf(RateLimitedException.class);
        }
        assertThatCode(() -> limiter.check("ada@example.com", "1.2.3.4")).doesNotThrowAnyException();
    }

    @Test
    void theAddressComesFromTheCurrentRequest() {
        LoginAttemptLimiter limiter = limiter(true, 1);
        try {
            for (String ip : new String[] {"6.6.6.6", "1.2.3.4"}) {
                var request = new org.springframework.mock.web.MockHttpServletRequest("POST", "/api/v1/auth/login");
                request.setRemoteAddr(ip);
                org.springframework.web.context.request.RequestContextHolder.setRequestAttributes(
                        new org.springframework.web.context.request.ServletRequestAttributes(request));
                assertThatCode(() -> limiter.check("ada@example.com")).as(ip).doesNotThrowAnyException();
            }
            assertThatThrownBy(() -> limiter.check("ada@example.com")).isInstanceOf(RateLimitedException.class);
        } finally {
            org.springframework.web.context.request.RequestContextHolder.resetRequestAttributes();
        }
    }

    @Test
    void guessingFromManyAddressesStillStopsAtTheAllIpsLimit() {
        LoginAttemptLimiter limiter = limiter(true, 2); // all IPs: 10 x 2 = 20
        for (int i = 0; i < 20; i++) {
            limiter.check("ada@example.com", "10.0.0." + i);
        }
        assertThatThrownBy(() -> limiter.check("ada@example.com", "10.0.1.1")).isInstanceOf(RateLimitedException.class);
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
