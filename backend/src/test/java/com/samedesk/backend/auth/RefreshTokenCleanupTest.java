package com.samedesk.backend.auth;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class RefreshTokenCleanupTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");

    private final TokenService tokens = mock(TokenService.class);
    private final RefreshTokenCleanup cleanup = new RefreshTokenCleanup(tokens, Clock.fixed(NOW, ZoneOffset.UTC), 24);

    @Test
    void deletesTokensThatRanOutMoreThanTheGraceAgo() {
        cleanup.cleanUp();

        verify(tokens).deleteExpiredBefore(NOW.minusSeconds(24 * 3600));
    }

    @Test
    void aFailedRunDoesNotThrow() {
        when(tokens.deleteExpiredBefore(NOW.minusSeconds(24 * 3600))).thenThrow(new IllegalStateException("db down"));

        cleanup.cleanUp(); // must not throw, or the schedule would stop
    }
}
