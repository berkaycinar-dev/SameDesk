package com.samedesk.backend.auth;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.OctetSequenceKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

/**
 * JWT signing (HS256). The {@link JwtDecoder} bean is shared: REST endpoints use it
 * through the resource-server filter, and the STOMP CONNECT check (realtime) can inject
 * the same bean to validate the token from the Authorization header.
 * <p>
 * Tokens carry a key id ({@code kid}) in the header. During a JWT_SECRET rotation the old value goes into
 * JWT_SECRET_PREVIOUS: tokens signed with it are still accepted until they run out (access tokens live 15 minutes;
 * refresh tokens are random values in the database and do not depend on the key).
 * <p>
 * Besides signature, issuer and expiry, the decoder checks the token's {@code ver} claim against the account's
 * token version ({@link TokenVersions}), so "sign out everywhere", a password change and account deletion end
 * access tokens (and new STOMP connections) at once.
 */
@Configuration
@EnableConfigurationProperties(JwtProperties.class)
public class JwtConfig {

    /** The local default in application.yml. Anyone can read it in the repo, so a server must not use it. */
    static final String DEV_SECRET = "dev-only-secret-change-me-0123456789abcdef";

    @Bean
    SecretKey jwtSecretKey(JwtProperties props, Environment env) {
        return secretKey(props.secret(), env.matchesProfiles("prod"));
    }

    static SecretKey secretKey(String secret, boolean prod) {
        byte[] bytes = secret == null ? new byte[0] : secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            throw new IllegalStateException("JWT_SECRET is missing or shorter than 32 bytes (it must be at least 32 bytes long)");
        }
        if (prod && DEV_SECRET.equals(secret)) {
            throw new IllegalStateException("JWT_SECRET is the public development value; set a new one, e.g. openssl rand -hex 32");
        }
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    @Bean
    JwtEncoder jwtEncoder(SecretKey jwtSecretKey) {
        OctetSequenceKey jwk = new OctetSequenceKey.Builder(jwtSecretKey)
                .keyID(keyId(jwtSecretKey))
                .algorithm(JWSAlgorithm.HS256)
                .build();
        return new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(jwk)));
    }

    @Bean
    JwtDecoder jwtDecoder(SecretKey jwtSecretKey, JwtProperties props, Environment env, TokenVersions versions,
                          AuthSessionService sessions) {
        OAuth2TokenValidator<Jwt> current = notRevoked(versions, sessions);
        List<JwtDecoder> decoders = new ArrayList<>();
        decoders.add(decoder(jwtSecretKey, props.issuer(), current));
        String previous = props.previousSecret();
        if (previous != null && !previous.isBlank()) {
            decoders.add(decoder(secretKey(previous, env.matchesProfiles("prod")), props.issuer(), current));
        }
        return decoders.size() == 1 ? decoders.getFirst() : new RotatingJwtDecoder(decoders);
    }

    /** The key id written in the token header: first 4 bytes of SHA-256 of the key, hex. Not secret. */
    static String keyId(SecretKey key) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(key.getEncoded());
            return HexFormat.of().formatHex(digest, 0, 4);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    static NimbusJwtDecoder decoder(SecretKey key, String issuer, OAuth2TokenValidator<Jwt> notRevoked) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key)
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        // Default checks (exp, nbf) and the issuer first: the revocation check reads the database (cached), so a
        // forged or expired token never gets that far.
        OAuth2TokenValidator<Jwt> validator = JwtValidators.createDefaultWithIssuer(issuer);
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(validator, notRevoked));
        return decoder;
    }

    /**
     * Fails a token whose {@code ver} claim (missing = 0) is not the account's current token version, or whose
     * {@code sid} session was ended (signed out of that device).
     */
    static OAuth2TokenValidator<Jwt> notRevoked(TokenVersions versions, AuthSessionService sessions) {
        OAuth2Error revoked = new OAuth2Error("invalid_token", "The token was revoked", null);
        return jwt -> {
            UUID userId;
            try {
                userId = UUID.fromString(String.valueOf(jwt.getSubject()));
            } catch (IllegalArgumentException e) {
                return OAuth2TokenValidatorResult.failure(revoked);
            }
            UUID sessionId;
            try {
                sessionId = sessionId(jwt);
            } catch (IllegalArgumentException e) {
                return OAuth2TokenValidatorResult.failure(revoked);
            }
            return versions.isCurrent(userId, version(jwt)) && sessions.isActive(sessionId)
                    ? OAuth2TokenValidatorResult.success() : OAuth2TokenValidatorResult.failure(revoked);
        };
    }

    /** The token version the token was issued with; tokens from before V17 have none and count as 0. */
    static long version(Jwt jwt) {
        Object claim = jwt.getClaims().get(TokenService.VERSION_CLAIM);
        return claim instanceof Number n ? n.longValue() : 0;
    }

    /** The session the token belongs to; null for tokens from before V21. A malformed value throws. */
    public static UUID sessionId(Jwt jwt) {
        Object claim = jwt.getClaims().get(TokenService.SESSION_CLAIM);
        return claim == null ? null : UUID.fromString(claim.toString());
    }

    /**
     * During a JWT_SECRET rotation: the current key first, then the previous one. The first failure is reported,
     * so an expired token signed with the current key still reads as expired.
     */
    static final class RotatingJwtDecoder implements JwtDecoder {

        private final List<JwtDecoder> decoders;

        RotatingJwtDecoder(List<JwtDecoder> decoders) {
            this.decoders = List.copyOf(decoders);
        }

        @Override
        public Jwt decode(String token) throws JwtException {
            JwtException first = null;
            for (JwtDecoder decoder : decoders) {
                try {
                    return decoder.decode(token);
                } catch (JwtException e) {
                    if (first == null) {
                        first = e;
                    }
                }
            }
            throw first;
        }
    }
}
