package com.samedesk.backend.auth;

import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Creates access tokens (JWT) and manages refresh tokens (opaque, single use, rotated).
 */
@Service
public class TokenService {

    static final String REFRESH_INVALID = "REFRESH_TOKEN_INVALID";
    /** Access token claim: the account's token version when the token was issued (TokenVersions). */
    static final String VERSION_CLAIM = "ver";
    private static final Logger log = LoggerFactory.getLogger(TokenService.class);

    private final JwtEncoder jwtEncoder;
    private final JwtProperties props;
    private final RefreshTokenRepository refreshTokens;
    private final UserRepository users;
    private final TokenVersions versions;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public TokenService(JwtEncoder jwtEncoder, JwtProperties props, RefreshTokenRepository refreshTokens,
                        UserRepository users, TokenVersions versions, Clock clock) {
        this.jwtEncoder = jwtEncoder;
        this.props = props;
        this.refreshTokens = refreshTokens;
        this.users = users;
        this.versions = versions;
        this.clock = clock;
    }

    public long accessTtlSeconds() {
        return props.accessTtlSeconds();
    }

    /**
     * JWT with iss, sub (user id), iat, exp, jti, username and ver (the account's token version, so raising it ends
     * the token early). No roles: room roles are read from the DB.
     */
    public String createAccessToken(UUID userId, String username, int tokenVersion) {
        Instant now = clock.instant();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(props.issuer())
                .subject(userId.toString())
                .issuedAt(now)
                .expiresAt(now.plusSeconds(props.accessTtlSeconds()))
                .id(UUID.randomUUID().toString())
                .claim("username", username)
                .claim(VERSION_CLAIM, tokenVersion)
                .build();
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        return jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    /** Creates a new refresh token, stores its hash, returns the raw value (shown to the client once). */
    @Transactional
    public String issueRefreshToken(UUID userId) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Instant now = clock.instant();
        refreshTokens.save(new RefreshToken(userId, hash(raw), now.plus(props.refreshTtlDays(), ChronoUnit.DAYS), now));
        return raw;
    }

    /**
     * Checks the token and marks it as used (single use). Returns the owner's user id.
     * If the token was already used, someone may have stolen it: the user is signed out everywhere (all refresh
     * tokens revoked, all access tokens and STOMP connections ended through the token version).
     * Exception: a second use within {@code refreshReuseGraceSeconds} of the first is two tabs of the same
     * person refreshing at once. That call is only refused (401), nothing is revoked; the tab that won got
     * the new pair and the other one reads it from the shared session.
     *
     * noRollbackFor: the revoke-all update must be kept even though we throw 401 afterwards.
     */
    @Transactional(noRollbackFor = UnauthorizedException.class)
    public UUID consumeRefreshToken(String raw) {
        Instant now = clock.instant();
        RefreshToken token = refreshTokens.findByTokenHash(hash(raw)).orElseThrow(TokenService::invalid);

        if (token.getRevokedAt() != null || !token.getExpiresAt().isAfter(now)) {
            throw invalid();
        }
        Instant usedAt = token.getUsedAt();
        if (usedAt == null && refreshTokens.markUsed(token.getId(), now) == 1) {
            return token.getUserId();
        }
        if (usedAt == null) {
            // Lost a race: the winner's commit is visible now (the update above reads the latest row).
            usedAt = refreshTokens.findByTokenHash(hash(raw)).map(RefreshToken::getUsedAt).orElse(null);
        }
        if (usedAt != null && !usedAt.plusSeconds(props.refreshReuseGraceSeconds()).isBefore(now)) {
            log.info("refresh token reused within the grace window user={}", token.getUserId());
            throw invalid();
        }
        log.warn("used refresh token presented again, signing the user out everywhere user={}", token.getUserId());
        signOutEverywhere(token.getUserId());
        throw invalid();
    }

    /**
     * Ends every session of the user: raises the token version (access tokens and STOMP connections stop at once)
     * and revokes all refresh tokens. Used by "sign out everywhere", password change/reset, a stolen refresh token
     * and account deletion.
     */
    @Transactional(noRollbackFor = UnauthorizedException.class)
    public void signOutEverywhere(UUID userId) {
        users.findById(userId).ifPresent(User::bumpTokenVersion);
        // The bulk update below flushes the version change first.
        refreshTokens.revokeAllForUser(userId, clock.instant());
        versions.forget(userId);
    }

    /** Revokes one refresh token (logout). Unknown token is ignored: logout always succeeds (contract: 204). */
    @Transactional
    public void revokeRefreshToken(String raw) {
        refreshTokens.findByTokenHash(hash(raw))
                .ifPresent(token -> refreshTokens.revoke(token.getId(), clock.instant()));
    }

    /** Deletes refresh tokens that ran out before the moment; returns how many. */
    @Transactional
    public int deleteExpiredBefore(Instant before) {
        return refreshTokens.deleteExpiredBefore(before);
    }

    static String hash(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private static UnauthorizedException invalid() {
        return new UnauthorizedException(REFRESH_INVALID, "Refresh token is invalid, expired or already used.");
    }
}
