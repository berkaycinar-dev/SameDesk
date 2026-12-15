package com.samedesk.backend.auth;

import com.samedesk.backend.realtime.AfterCommit;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.springframework.stereotype.Component;

/**
 * Says whether an access token is still valid against the account's {@code token_version} (V17). Every access
 * token carries the version it was issued with (claim {@code ver}, missing = 0). The REST decoder (JwtConfig) and
 * the STOMP connection (StompRoomAccess) both ask here, so raising the number ends both at once.
 * <p>
 * The number is read from the database and kept in memory for {@link #TTL}, so a busy client does not cost a query
 * per request. Whoever raises the number calls {@link #forget} so this server sees it at once; with one server
 * (report item 31) revocation is immediate, with more it would take up to {@link #TTL}.
 */
@Component
public class TokenVersions {

    static final Duration TTL = Duration.ofSeconds(30);
    /** Above this many cached accounts the cache starts over (bounded memory, no extra library). */
    static final int MAX_ENTRIES = 10_000;
    /** Cached for an account that does not exist (deleted): no token of it is valid. */
    private static final int MISSING = -1;

    private final UserRepository users;
    private final Clock clock;
    private final ConcurrentMap<UUID, Cached> cache = new ConcurrentHashMap<>();

    public TokenVersions(UserRepository users, Clock clock) {
        this.users = users;
        this.clock = clock;
    }

    /** True when a token issued with {@code version} for this account is still valid. */
    public boolean isCurrent(UUID userId, long version) {
        Instant now = clock.instant();
        Cached cached = cache.get(userId);
        if (cached == null || !cached.readAt().plus(TTL).isAfter(now)) {
            if (cache.size() >= MAX_ENTRIES) {
                cache.clear();
            }
            cached = new Cached(users.findTokenVersion(userId).orElse(MISSING), now);
            cache.put(userId, cached);
        }
        return cached.version() != MISSING && cached.version() == version;
    }

    /**
     * Drops the cached number now and again after the running transaction commits (a request racing the commit
     * could otherwise cache the old number for {@link #TTL}). Call it whenever the number is raised.
     */
    public void forget(UUID userId) {
        cache.remove(userId);
        AfterCommit.run(() -> cache.remove(userId));
    }

    private record Cached(int version, Instant readAt) {
    }
}
