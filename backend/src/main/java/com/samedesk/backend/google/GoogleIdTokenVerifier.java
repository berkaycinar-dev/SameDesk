package com.samedesk.backend.google;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

/**
 * Checks an id_token from Google's token endpoint before anything trusts it (OpenID Connect Core 3.1.3.7):
 * <ul>
 *   <li>signature: RS256 with one of Google's published keys (fetched from the JWKS address and cached);</li>
 *   <li>iss is Google; aud contains our client id, and with several audiences azp is our client id;</li>
 *   <li>exp not passed (one minute clock skew), iat present;</li>
 *   <li>nonce equals the one stored when this sign-in started (no replay of another sign-in's token);</li>
 *   <li>sub and email present, email_verified true (otherwise 409 GOOGLE_EMAIL_NOT_VERIFIED).</li>
 * </ul>
 * Anything else wrong: 409 GOOGLE_SIGNIN_FAILED. Claims are never logged.
 */
public class GoogleIdTokenVerifier {

    static final Set<String> ISSUERS = Set.of("https://accounts.google.com", "accounts.google.com");
    private static final Logger log = LoggerFactory.getLogger(GoogleIdTokenVerifier.class);

    private final NimbusJwtDecoder decoder;
    private final String clientId;

    /** decoder: checks the signature; the time and claim checks are added here. */
    public GoogleIdTokenVerifier(NimbusJwtDecoder decoder, String clientId, Clock clock) {
        JwtTimestampValidator timestamps = new JwtTimestampValidator(Duration.ofMinutes(1));
        timestamps.setClock(clock);
        decoder.setJwtValidator(timestamps);
        this.decoder = decoder;
        this.clientId = clientId;
    }

    /** Google's real keys (fetched on the first sign-in, not at start-up). */
    public static GoogleIdTokenVerifier forGoogle(GoogleProperties properties, Clock clock) {
        return new GoogleIdTokenVerifier(NimbusJwtDecoder.withJwkSetUri(properties.jwkSetUri()).build(),
                properties.clientId(), clock);
    }

    public GoogleIdentity verify(String idToken, String expectedNonce) {
        Jwt jwt;
        try {
            jwt = decoder.decode(idToken);
        } catch (JwtException e) {
            log.warn("google id_token refused: {}", e.getClass().getSimpleName());
            throw GoogleErrors.failed();
        }
        String issuer = jwt.getClaimAsString("iss");
        List<String> audience = jwt.getAudience();
        String azp = jwt.getClaimAsString("azp");
        String nonce = jwt.getClaimAsString("nonce");
        String sub = jwt.getSubject();
        String email = jwt.getClaimAsString("email");
        boolean ok = issuer != null && ISSUERS.contains(issuer)
                && audience != null && audience.contains(clientId)
                && (audience.size() == 1 || clientId.equals(azp))
                && (azp == null || clientId.equals(azp))
                && jwt.getExpiresAt() != null && jwt.getIssuedAt() != null
                && sameNonce(nonce, expectedNonce)
                && sub != null && !sub.isBlank() && sub.length() <= 255
                && email != null && !email.isBlank() && email.length() <= 254;
        if (!ok) {
            log.warn("google id_token claims refused");
            throw GoogleErrors.failed();
        }
        if (!emailVerified(jwt.getClaims().get("email_verified"))) {
            throw GoogleErrors.conflict(GoogleErrors.EMAIL_NOT_VERIFIED, "Google has not verified this e-mail address.");
        }
        return new GoogleIdentity(sub, email.trim().toLowerCase(Locale.ROOT), authTime(jwt.getClaims().get("auth_time")));
    }

    /** auth_time is seconds since the epoch; anything else counts as missing. */
    private static Instant authTime(Object claim) {
        if (claim instanceof Number n) {
            return Instant.ofEpochSecond(n.longValue());
        }
        if (claim instanceof Instant i) {
            return i;
        }
        return null;
    }

    /** Google sends a boolean; older tokens had the string "true". */
    private static boolean emailVerified(Object claim) {
        return Boolean.TRUE.equals(claim) || "true".equals(claim);
    }

    private static boolean sameNonce(String actual, String expected) {
        return actual != null && expected != null && MessageDigest.isEqual(
                actual.getBytes(StandardCharsets.UTF_8), expected.getBytes(StandardCharsets.UTF_8));
    }
}
