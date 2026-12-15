package com.samedesk.backend.github;

import com.samedesk.backend.github.GithubOAuthClient.GithubUnavailableException;
import com.samedesk.backend.github.GithubOAuthClient.UserToken;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Keeps a linked person's GitHub App user token (encrypted) for late commit credit, and renews it: GitHub App
 * user tokens expire after 8 hours and are renewed with the refresh token (valid 6 months, replaced on every
 * renewal). A token GitHub no longer accepts (refresh refused, 401, key changed) is dropped: then the person
 * gets late credit again after linking once more. Dev mode's stand-in accounts have no token.
 */
@Service
public class GithubTokenService {

    /** Renew this long before the token runs out, so a poll never starts with a token about to die. */
    static final Duration RENEW_BEFORE = Duration.ofMinutes(5);

    private static final Logger log = LoggerFactory.getLogger(GithubTokenService.class);

    private final GithubTokenRepository tokens;
    private final GithubTokenCipher cipher;
    private final GithubOAuthClient oauth;
    private final Clock clock;
    private final TransactionTemplate tx;

    public GithubTokenService(GithubTokenRepository tokens, GithubTokenCipher cipher, GithubOAuthClient oauth,
                              Clock clock, TransactionTemplate tx) {
        this.tokens = tokens;
        this.cipher = cipher;
        this.oauth = oauth;
        this.clock = clock;
        this.tx = tx;
    }

    /** Keeps (or replaces) the person's token. The person's link must exist (foreign key). */
    @Transactional
    public void save(UUID userId, UserToken token) {
        Instant now = clock.instant();
        String access = cipher.encrypt(token.accessToken(), userId);
        String refresh = token.refreshToken() == null ? null : cipher.encrypt(token.refreshToken(), userId);
        Optional<GithubToken> kept = tokens.findById(userId);
        if (kept.isPresent()) {
            kept.get().replace(access, token.expiresAt(), refresh, token.refreshExpiresAt(), now);
        } else {
            tokens.save(new GithubToken(userId, access, token.expiresAt(), refresh, token.refreshExpiresAt(), now));
        }
    }

    /** True when a token is kept for the person (it may still turn out to be refused by GitHub). */
    @Transactional(readOnly = true)
    public boolean has(UUID userId) {
        return tokens.existsById(userId);
    }

    /** Drops the person's token (GitHub refused it). */
    @Transactional
    public void remove(UUID userId) {
        tokens.findById(userId).ifPresent(t -> {
            tokens.delete(t);
            log.info("github user token dropped user={}", userId);
        });
    }

    /**
     * A usable access token, renewed first when it is about to run out. Empty when none is kept, it cannot be
     * read or renewed (then it is dropped), or GitHub is unreachable while the token has already run out.
     * <p>
     * The renewal call to GitHub runs between two short transactions (read, then write), so a slow GitHub does
     * not hold a database connection.
     */
    public Optional<String> accessToken(UUID userId) {
        Kept kept = tx.execute(s -> readForUse(userId));
        if (kept == null) {
            return Optional.empty();
        }
        if (kept.refresh() == null) {
            return Optional.of(kept.access());
        }
        try {
            Optional<UserToken> renewed = oauth.refresh(kept.refresh());
            if (renewed.isEmpty()) {
                tx.executeWithoutResult(s -> tokens.findById(userId).ifPresent(t -> drop(t, "refresh refused")));
                return Optional.empty();
            }
            UserToken t = renewed.get();
            Instant now = clock.instant();
            tx.executeWithoutResult(s -> tokens.findById(userId).ifPresent(row -> row.replace(
                    cipher.encrypt(t.accessToken(), userId), t.expiresAt(),
                    t.refreshToken() == null ? null : cipher.encrypt(t.refreshToken(), userId), t.refreshExpiresAt(),
                    now)));
            return Optional.of(t.accessToken());
        } catch (GithubUnavailableException e) {
            log.warn("github user token not renewed now user={}: {}", userId, e.getMessage());
            return kept.expired() ? Optional.empty() : Optional.of(kept.access());
        }
    }

    /**
     * What {@link #accessToken} needs, read in one transaction: null when there is no usable token (none kept,
     * unreadable or run out without a way to renew: then it is dropped). {@code refresh} is set only when the
     * token should be renewed now.
     */
    private Kept readForUse(UUID userId) {
        GithubToken kept = tokens.findById(userId).orElse(null);
        if (kept == null) {
            return null;
        }
        String access = cipher.decrypt(kept.getAccessToken(), userId);
        if (access == null) {
            drop(kept, "unreadable");
            return null;
        }
        Instant now = clock.instant();
        rewriteIfStale(kept, access, now);
        Instant expires = kept.getAccessExpiresAt();
        if (expires == null || expires.minus(RENEW_BEFORE).isAfter(now)) {
            return new Kept(access, null, false);
        }
        boolean expired = !expires.isAfter(now);

        String refresh = cipher.decrypt(kept.getRefreshToken(), userId);
        Instant refreshExpires = kept.getRefreshExpiresAt();
        if (refresh == null || (refreshExpires != null && !refreshExpires.isAfter(now))) {
            if (expired) {
                drop(kept, "expired");
                return null;
            }
            return new Kept(access, null, false);
        }
        return new Kept(access, refresh, expired);
    }

    /** A decrypted token; refresh only when it should be renewed now. */
    private record Kept(String access, String refresh, boolean expired) {
    }

    /**
     * Re-encrypts every kept token that is not yet in the current format with the current key (after the key was
     * separated from the JWT secret or rotated), so the old key can later be removed. Values no key opens are
     * left as they are; they are dropped on their next read. Returns how many were re-encrypted.
     */
    @Transactional
    public int rewriteStale() {
        Instant now = clock.instant();
        int rewritten = 0;
        for (GithubToken kept : tokens.findAll()) {
            String access = cipher.decrypt(kept.getAccessToken(), kept.getUserId());
            if (access != null && rewriteIfStale(kept, access, now)) {
                rewritten++;
            }
        }
        return rewritten;
    }

    private boolean rewriteIfStale(GithubToken kept, String access, Instant now) {
        boolean refreshStale = kept.getRefreshToken() != null && !cipher.isCurrent(kept.getRefreshToken());
        if (cipher.isCurrent(kept.getAccessToken()) && !refreshStale) {
            return false;
        }
        UUID userId = kept.getUserId();
        String refresh = kept.getRefreshToken() == null ? null : cipher.decrypt(kept.getRefreshToken(), userId);
        // A refresh token no key opens is dropped from the row; the access token is kept until it runs out.
        kept.replace(cipher.encrypt(access, userId), kept.getAccessExpiresAt(),
                refresh == null ? null : cipher.encrypt(refresh, userId),
                refresh == null ? null : kept.getRefreshExpiresAt(), now);
        return true;
    }

    private void drop(GithubToken kept, String why) {
        tokens.delete(kept);
        log.info("github user token dropped user={} reason={}", kept.getUserId(), why);
    }
}
