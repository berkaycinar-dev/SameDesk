package com.samedesk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.user.UserRepository;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Unit test: the repository is a mock, the clock moves by hand. */
class TokenVersionsTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");

    private final UserRepository users = mock(UserRepository.class);
    private final MutableClock clock = new MutableClock(NOW);
    private final TokenVersions versions = new TokenVersions(users, clock);
    private final UUID userId = UUID.randomUUID();

    @Test
    void onlyTheCurrentVersionIsValidAndTheValueIsCached() {
        when(users.findTokenVersion(userId)).thenReturn(Optional.of(2));

        assertThat(versions.isCurrent(userId, 2)).isTrue();
        assertThat(versions.isCurrent(userId, 1)).isFalse();
        assertThat(versions.isCurrent(userId, 3)).isFalse();
        verify(users, times(1)).findTokenVersion(userId);
    }

    @Test
    void forgetMakesARaisedVersionVisibleAtOnce() {
        when(users.findTokenVersion(userId)).thenReturn(Optional.of(0));
        assertThat(versions.isCurrent(userId, 0)).isTrue();

        when(users.findTokenVersion(userId)).thenReturn(Optional.of(1));
        assertThat(versions.isCurrent(userId, 0)).as("still cached").isTrue();

        versions.forget(userId);
        assertThat(versions.isCurrent(userId, 0)).isFalse();
        assertThat(versions.isCurrent(userId, 1)).isTrue();
    }

    @Test
    void aNumberReadWhileItWasBeingRaisedIsNotRemembered() {
        when(users.findTokenVersion(userId)).thenAnswer(call -> {
            versions.forget(userId); // the raise commits after this read saw the old number
            return Optional.of(0);
        }).thenReturn(Optional.of(1));
        versions.isCurrent(userId, 0);

        assertThat(versions.isCurrent(userId, 0)).as("the old number was not cached").isFalse();
    }

    @Test
    void theCacheIsReadAgainAfterItsTimeToLive() {
        when(users.findTokenVersion(userId)).thenReturn(Optional.of(0));
        assertThat(versions.isCurrent(userId, 0)).isTrue();

        when(users.findTokenVersion(userId)).thenReturn(Optional.of(1));
        clock.set(NOW.plus(TokenVersions.TTL));
        assertThat(versions.isCurrent(userId, 0)).isFalse();
    }

    @Test
    void noTokenOfAMissingAccountIsValid() {
        when(users.findTokenVersion(userId)).thenReturn(Optional.empty());

        assertThat(versions.isCurrent(userId, 0)).isFalse();
    }

    static final class MutableClock extends java.time.Clock {
        private Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void set(Instant now) {
            this.now = now;
        }

        @Override
        public java.time.ZoneId getZone() {
            return java.time.ZoneOffset.UTC;
        }

        @Override
        public java.time.Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
