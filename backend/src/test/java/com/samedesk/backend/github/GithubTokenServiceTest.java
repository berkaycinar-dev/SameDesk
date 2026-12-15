package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.github.GithubOAuthClient.GithubUnavailableException;
import com.samedesk.backend.github.GithubOAuthClient.UserToken;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

/** Unit test: the repository and the OAuth client are mocks; the cipher is real. */
class GithubTokenServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final UUID ME = UUID.randomUUID();

    private final GithubTokenRepository tokens = mock(GithubTokenRepository.class);
    private final GithubOAuthClient oauth = mock(GithubOAuthClient.class);
    private final GithubTokenCipher cipher =
            new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), "jwt-secret-0123456789abcdef0123456789");
    private final GithubTokenService service =
            new GithubTokenService(tokens, cipher, oauth, Clock.fixed(NOW, ZoneOffset.UTC),
                    new TransactionTemplate(mock(PlatformTransactionManager.class)));

    @Test
    void savedTokensAreEncrypted() {
        service.save(ME, new UserToken("ghu_a", NOW.plusSeconds(28_800), "ghr_a", NOW.plusSeconds(86_400)));

        ArgumentCaptor<GithubToken> saved = ArgumentCaptor.forClass(GithubToken.class);
        verify(tokens).save(saved.capture());
        assertThat(saved.getValue().getAccessToken()).doesNotContain("ghu_a");
        assertThat(cipher.decrypt(saved.getValue().getAccessToken(), ME)).isEqualTo("ghu_a");
        assertThat(cipher.decrypt(saved.getValue().getRefreshToken(), ME)).isEqualTo("ghr_a");
    }

    @Test
    void aFreshTokenIsUsedAsItIs() {
        kept("ghu_a", NOW.plusSeconds(3600), "ghr_a", NOW.plusSeconds(86_400));

        assertThat(service.accessToken(ME)).contains("ghu_a");
        verify(oauth, never()).refresh(anyString());
    }

    @Test
    void aTokenThatNeverExpiresIsUsedAsItIs() {
        kept("ghu_a", null, null, null);

        assertThat(service.accessToken(ME)).contains("ghu_a");
    }

    @Test
    void aTokenAboutToRunOutIsRenewedAndTheNewPairKept() {
        GithubToken token = kept("ghu_old", NOW.plusSeconds(60), "ghr_old", NOW.plusSeconds(86_400));
        when(oauth.refresh("ghr_old")).thenReturn(Optional.of(
                new UserToken("ghu_new", NOW.plusSeconds(28_800), "ghr_new", NOW.plusSeconds(15_897_600))));

        assertThat(service.accessToken(ME)).contains("ghu_new");
        assertThat(cipher.decrypt(token.getAccessToken(), ME)).isEqualTo("ghu_new");
        assertThat(cipher.decrypt(token.getRefreshToken(), ME)).isEqualTo("ghr_new");
    }

    @Test
    void aRefusedRenewalDropsTheToken() {
        GithubToken token = kept("ghu_old", NOW.minusSeconds(60), "ghr_old", NOW.plusSeconds(86_400));
        when(oauth.refresh("ghr_old")).thenReturn(Optional.empty());

        assertThat(service.accessToken(ME)).isEmpty();
        verify(tokens).delete(token);
    }

    @Test
    void githubUnreachableKeepsTheTokenAndUsesItWhileItStillWorks() {
        GithubToken token = kept("ghu_old", NOW.plusSeconds(60), "ghr_old", NOW.plusSeconds(86_400));
        when(oauth.refresh("ghr_old")).thenThrow(new GithubUnavailableException("down"));

        assertThat(service.accessToken(ME)).contains("ghu_old");

        ReflectionTestUtils.setField(token, "accessExpiresAt", NOW.minusSeconds(1));
        assertThat(service.accessToken(ME)).isEmpty();
        verify(tokens, never()).delete(any());
    }

    @Test
    void anExpiredTokenWithAnExpiredRefreshTokenIsDropped() {
        GithubToken token = kept("ghu_old", NOW.minusSeconds(60), "ghr_old", NOW.minusSeconds(1));

        assertThat(service.accessToken(ME)).isEmpty();
        verify(tokens).delete(token);
        verify(oauth, never()).refresh(anyString());
    }

    @Test
    void aTokenThatDoesNotDecryptIsDropped() {
        GithubToken token = new GithubToken(ME, "v1:garbage", null, null, null, NOW);
        when(tokens.findById(ME)).thenReturn(Optional.of(token));

        assertThat(service.accessToken(ME)).isEmpty();
        verify(tokens).delete(token);
    }

    @Test
    void anOldFormatTokenIsReEncryptedWithTheCurrentKeyWhenRead() throws Exception {
        String jwtDerived = "samedesk-github-token-key:jwt-secret-0123456789abcdef0123456789";
        GithubToken token = new GithubToken(ME, GithubTokenCipherTest.v1(jwtDerived, "ghu_old"), NOW.plusSeconds(3600),
                GithubTokenCipherTest.v1(jwtDerived, "ghr_old"), NOW.plusSeconds(86_400), NOW);
        when(tokens.findById(ME)).thenReturn(Optional.of(token));

        assertThat(service.accessToken(ME)).contains("ghu_old");
        assertThat(cipher.isCurrent(token.getAccessToken())).isTrue();
        assertThat(cipher.isCurrent(token.getRefreshToken())).isTrue();
        assertThat(cipher.decrypt(token.getRefreshToken(), ME)).isEqualTo("ghr_old");
        assertThat(token.getRefreshExpiresAt()).isEqualTo(NOW.plusSeconds(86_400));
    }

    @Test
    void rewriteStaleTouchesOnlyOldReadableRows() throws Exception {
        String jwtDerived = "samedesk-github-token-key:jwt-secret-0123456789abcdef0123456789";
        UUID other = UUID.randomUUID();
        GithubToken old = new GithubToken(ME, GithubTokenCipherTest.v1(jwtDerived, "ghu_old"), null, null, null, NOW);
        GithubToken current = new GithubToken(other, cipher.encrypt("ghu_new", other), null, null, null, NOW);
        String currentValue = current.getAccessToken();
        GithubToken unreadable = new GithubToken(UUID.randomUUID(), "v1:garbage", null, null, null, NOW);
        when(tokens.findAll()).thenReturn(java.util.List.of(old, current, unreadable));

        assertThat(service.rewriteStale()).isEqualTo(1);
        assertThat(cipher.decrypt(old.getAccessToken(), ME)).isEqualTo("ghu_old");
        assertThat(current.getAccessToken()).isEqualTo(currentValue);
        assertThat(unreadable.getAccessToken()).isEqualTo("v1:garbage");
    }

    private GithubToken kept(String access, Instant expires, String refresh, Instant refreshExpires) {
        GithubToken token = new GithubToken(ME, cipher.encrypt(access, ME), expires,
                refresh == null ? null : cipher.encrypt(refresh, ME), refreshExpires, NOW);
        when(tokens.findById(ME)).thenReturn(Optional.of(token));
        return token;
    }
}
