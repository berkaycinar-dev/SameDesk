package com.samedesk.backend.account;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One-time links sent by e-mail (password reset, e-mail verification, e-mail change). The raw token (32 random
 * bytes) only goes into the mail; the database keeps its SHA-256 hash. A token works once, runs out after its
 * purpose's time, and asking for a new one uses up the older ones of the same purpose.
 */
@Service
public class AccountTokenService {

    private final AccountTokenRepository tokens;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public AccountTokenService(AccountTokenRepository tokens, Clock clock) {
        this.tokens = tokens;
        this.clock = clock;
    }

    /** Makes a new token for the purpose (older open ones of it stop working) and returns the raw value. */
    @Transactional
    public String issue(UUID userId, AccountTokenPurpose purpose, String email, Duration ttl) {
        Instant now = clock.instant();
        tokens.useUpOpen(userId, purpose, now);
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        tokens.save(new AccountToken(userId, purpose, hash(raw), email, now.plus(ttl), now));
        return raw;
    }

    /**
     * Uses the token up and returns it, or empty when it is unknown, of another purpose, run out or already used.
     * Two parallel uses: only one gets it.
     */
    @Transactional
    public Optional<AccountToken> consume(String raw, AccountTokenPurpose purpose) {
        return consumeAny(raw, Set.of(purpose));
    }

    /** Like {@link #consume(String, AccountTokenPurpose)}, for a token that may have any of the purposes. */
    @Transactional
    public Optional<AccountToken> consumeAny(String raw, Set<AccountTokenPurpose> purposes) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        Instant now = clock.instant();
        return tokens.findByTokenHash(hash(raw))
                .filter(t -> purposes.contains(t.getPurpose()))
                .filter(t -> t.getUsedAt() == null && t.getExpiresAt().isAfter(now))
                .filter(t -> tokens.markUsed(t.getId(), now) == 1);
    }

    /** Uses up every open token of the purpose (e.g. reset links after the password changed). */
    @Transactional
    public void useUpOpen(UUID userId, AccountTokenPurpose purpose) {
        tokens.useUpOpen(userId, purpose, clock.instant());
    }

    @Transactional
    public int deleteExpiredBefore(Instant before) {
        return tokens.deleteExpiredBefore(before);
    }

    static String hash(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
