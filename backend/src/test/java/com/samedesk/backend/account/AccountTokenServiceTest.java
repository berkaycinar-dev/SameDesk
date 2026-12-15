package com.samedesk.backend.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class AccountTokenServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");

    private final AccountTokenRepository repo = mock(AccountTokenRepository.class);
    private final AccountTokenService service = new AccountTokenService(repo, Clock.fixed(NOW, ZoneOffset.UTC));
    private final UUID userId = UUID.randomUUID();

    @Test
    void issueKeepsOnlyTheHashAndUsesUpOlderLinks() {
        String raw = service.issue(userId, AccountTokenPurpose.PASSWORD_RESET, "ada@example.com", Duration.ofMinutes(30));

        ArgumentCaptor<AccountToken> saved = ArgumentCaptor.forClass(AccountToken.class);
        verify(repo).useUpOpen(userId, AccountTokenPurpose.PASSWORD_RESET, NOW);
        verify(repo).save(saved.capture());
        assertThat(raw).hasSizeGreaterThan(40);
        assertThat(saved.getValue().getTokenHash()).isEqualTo(AccountTokenService.hash(raw)).isNotEqualTo(raw);
        assertThat(saved.getValue().getExpiresAt()).isEqualTo(NOW.plusSeconds(1800));
        assertThat(saved.getValue().getEmail()).isEqualTo("ada@example.com");
    }

    @Test
    void aValidTokenIsUsedUpOnce() {
        AccountToken token = stored(AccountTokenPurpose.PASSWORD_RESET, NOW.plusSeconds(60));
        when(repo.findByTokenHash(AccountTokenService.hash("raw"))).thenReturn(Optional.of(token));
        when(repo.markUsed(any(), any())).thenReturn(1, 0);

        assertThat(service.consume("raw", AccountTokenPurpose.PASSWORD_RESET)).contains(token);
        assertThat(service.consume("raw", AccountTokenPurpose.PASSWORD_RESET)).as("second click lost the race").isEmpty();
    }

    @Test
    void expiredWrongPurposeAndUnknownTokensAreRefused() {
        when(repo.findByTokenHash(AccountTokenService.hash("old")))
                .thenReturn(Optional.of(stored(AccountTokenPurpose.PASSWORD_RESET, NOW)));
        when(repo.findByTokenHash(AccountTokenService.hash("verify")))
                .thenReturn(Optional.of(stored(AccountTokenPurpose.EMAIL_VERIFY, NOW.plusSeconds(60))));
        when(repo.markUsed(any(), any())).thenReturn(1);

        assertThat(service.consume("old", AccountTokenPurpose.PASSWORD_RESET)).isEmpty();
        assertThat(service.consume("verify", AccountTokenPurpose.PASSWORD_RESET)).isEmpty();
        assertThat(service.consume("unknown", AccountTokenPurpose.PASSWORD_RESET)).isEmpty();
        assertThat(service.consume("", AccountTokenPurpose.PASSWORD_RESET)).isEmpty();
    }

    private AccountToken stored(AccountTokenPurpose purpose, Instant expiresAt) {
        return new AccountToken(userId, purpose, "hash", "ada@example.com", expiresAt, NOW.minusSeconds(60));
    }
}
