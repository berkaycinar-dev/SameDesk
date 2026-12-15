package com.samedesk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;

class JwtConfigTest {

    private static final String STRONG = "3f9a1c7e5b2d8f4a6c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d1f3a";

    @Test
    void rejectsShortSecret() {
        assertThatThrownBy(() -> JwtConfig.secretKey("too-short", false))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("at least 32 bytes");
    }

    @Test
    void rejectsMissingSecret() {
        assertThatThrownBy(() -> JwtConfig.secretKey(null, true))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void prodRejectsPublicDevSecret() {
        assertThatThrownBy(() -> JwtConfig.secretKey(JwtConfig.DEV_SECRET, true))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("development value");
    }

    @Test
    void localDevMayUseDevSecret() {
        assertThat(JwtConfig.secretKey(JwtConfig.DEV_SECRET, false).getAlgorithm()).isEqualTo("HmacSHA256");
    }

    @Test
    void prodAcceptsStrongSecret() {
        assertThat(JwtConfig.secretKey(STRONG, true).getAlgorithm()).isEqualTo("HmacSHA256");
    }

    /** Every token version counts as current, so these tests only look at keys. */
    private static final TokenVersions ALL_CURRENT = allCurrent();

    private static TokenVersions allCurrent() {
        TokenVersions versions = org.mockito.Mockito.mock(TokenVersions.class);
        org.mockito.Mockito.when(versions.isCurrent(org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyLong())).thenReturn(true);
        return versions;
    }

    private static final UUID SESSION = UUID.randomUUID();
    /** Every session counts as active. */
    private static final AuthSessionService ALL_ACTIVE = allActive();

    private static AuthSessionService allActive() {
        AuthSessionService sessions = org.mockito.Mockito.mock(AuthSessionService.class);
        org.mockito.Mockito.when(sessions.isActive(org.mockito.ArgumentMatchers.any())).thenReturn(true);
        return sessions;
    }

    private static final String OLD = "old-secret-0123456789abcdef0123456789abcdef";
    private static final String OTHER = "other-secret-0123456789abcdef0123456789abcd";

    private static String token(String secret) {
        SecretKey key = JwtConfig.secretKey(secret, false);
        TokenService tokens = new TokenService(new JwtConfig().jwtEncoder(key), props(secret, ""), null, null, null,
                null, Clock.systemUTC());
        return tokens.createAccessToken(UUID.randomUUID(), "ada_l", 0, SESSION);
    }

    private static JwtProperties props(String secret, String previous) {
        return new JwtProperties(secret, "samedesk-backend", 900, 14, previous, 10);
    }

    private static JwtDecoder decoder(String secret, String previous) {
        return new JwtConfig().jwtDecoder(JwtConfig.secretKey(secret, false), props(secret, previous),
                new MockEnvironment(), ALL_CURRENT, ALL_ACTIVE);
    }

    @Test
    void tokensNameTheirKey() {
        JwtDecoder decoder = decoder(STRONG, "");

        assertThat(decoder.decode(token(STRONG)).getHeaders().get("kid"))
                .isEqualTo(JwtConfig.keyId(JwtConfig.secretKey(STRONG, false)));
    }

    @Test
    void duringARotationTokensSignedWithThePreviousSecretStillPass() {
        String old = token(OLD);

        assertThat(decoder(STRONG, OLD).decode(old).getClaimAsString("username")).isEqualTo("ada_l");
        assertThat(decoder(STRONG, OLD).decode(token(STRONG)).getClaimAsString("username")).isEqualTo("ada_l");
        assertThatThrownBy(() -> decoder(STRONG, "").decode(old)).isInstanceOf(JwtException.class);
        assertThatThrownBy(() -> decoder(STRONG, OLD).decode(token(OTHER))).isInstanceOf(JwtException.class);
    }

    @Test
    void aShortPreviousSecretIsRefused() {
        assertThatThrownBy(() -> decoder(STRONG, "short")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void aTokenWithAnOldTokenVersionIsRefused() {
        TokenVersions versions = org.mockito.Mockito.mock(TokenVersions.class);
        JwtDecoder decoder = new JwtConfig().jwtDecoder(JwtConfig.secretKey(STRONG, false), props(STRONG, ""),
                new MockEnvironment(), versions, ALL_ACTIVE);
        String token = token(STRONG);

        org.mockito.Mockito.when(versions.isCurrent(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.eq(0L)))
                .thenReturn(true);
        assertThat(decoder.decode(token).getClaims().get("ver")).isNotNull();

        org.mockito.Mockito.when(versions.isCurrent(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.eq(0L)))
                .thenReturn(false);
        assertThatThrownBy(() -> decoder.decode(token)).isInstanceOf(JwtException.class).hasMessageContaining("revoked");
    }

    @Test
    void aTokenOfASignedOutDeviceIsRefused() {
        AuthSessionService sessions = org.mockito.Mockito.mock(AuthSessionService.class);
        JwtDecoder decoder = new JwtConfig().jwtDecoder(JwtConfig.secretKey(STRONG, false), props(STRONG, ""),
                new MockEnvironment(), ALL_CURRENT, sessions);
        String token = token(STRONG);

        org.mockito.Mockito.when(sessions.isActive(SESSION)).thenReturn(true);
        assertThat(decoder.decode(token).getClaimAsString("sid")).isEqualTo(SESSION.toString());

        org.mockito.Mockito.when(sessions.isActive(SESSION)).thenReturn(false);
        assertThatThrownBy(() -> decoder.decode(token)).isInstanceOf(JwtException.class).hasMessageContaining("revoked");
    }
}
