package com.samedesk.backend.auth;

import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.realtime.AfterCommit;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Signed-in devices (report item 43): the list, and ending one session or all the others. Ending a session revokes
 * its refresh tokens and, through {@link #isActive}, its access tokens and STOMP connections.
 * <p>
 * {@link #isActive} is asked on every authenticated request, like {@link TokenVersions}: the answer is kept for
 * {@link #TTL} and dropped at once (and again after the commit) when this server ends the session.
 */
@Service
public class AuthSessionService {

    static final Duration TTL = Duration.ofSeconds(30);
    static final int MAX_ENTRIES = 10_000;

    private final AuthSessionRepository sessions;
    private final RefreshTokenRepository refreshTokens;
    private final Clock clock;
    private final ConcurrentMap<UUID, Cached> cache = new ConcurrentHashMap<>();

    public AuthSessionService(AuthSessionRepository sessions, RefreshTokenRepository refreshTokens, Clock clock) {
        this.sessions = sessions;
        this.refreshTokens = refreshTokens;
        this.clock = clock;
    }

    /**
     * False once the session was ended (sign out of that device, logout, sign out everywhere). A token without a
     * session ({@code sessionId} null: issued before V21) only answers to the token version.
     */
    public boolean isActive(UUID sessionId) {
        if (sessionId == null) {
            return true;
        }
        Instant now = clock.instant();
        Cached cached = cache.get(sessionId);
        if (cached == null || !cached.readAt().plus(TTL).isAfter(now)) {
            if (cache.size() >= MAX_ENTRIES) {
                cache.clear();
            }
            cached = new Cached(sessions.isNotRevoked(sessionId), now);
            cache.put(sessionId, cached);
        }
        return cached.active();
    }

    /** A new session for a sign-in on this device. */
    @Transactional
    public UUID start(UUID userId, String device) {
        return sessions.save(new AuthSession(userId, device, clock.instant())).getId();
    }

    @Transactional(readOnly = true)
    public List<SessionResponse> list(UUID userId, UUID currentSessionId) {
        return sessions.findLive(userId, clock.instant()).stream()
                .map(s -> SessionResponse.from(s, currentSessionId))
                .toList();
    }

    /** Ends one of the caller's sessions (it may be the current one). 404 when it is not theirs or already over. */
    @Transactional
    public void revoke(UUID userId, UUID sessionId) {
        sessions.findLive(sessionId, userId, clock.instant()).orElseThrow(
                () -> new NotFoundException("AUTH_SESSION_NOT_FOUND", "Session not found."));
        end(List.of(sessionId));
    }

    /** Ends every session of the caller except the current one. Returns how many ended. */
    @Transactional
    public int revokeOthers(UUID userId, UUID currentSessionId) {
        List<UUID> others = sessions.findLive(userId, clock.instant()).stream()
                .map(AuthSession::getId)
                .filter(id -> !id.equals(currentSessionId))
                .toList();
        end(others);
        return others.size();
    }

    /** Ends the sessions and revokes their refresh tokens. */
    @Transactional
    public void end(List<UUID> sessionIds) {
        if (sessionIds.isEmpty()) {
            return;
        }
        Instant now = clock.instant();
        sessions.revoke(sessionIds, now);
        refreshTokens.revokeAllForSessions(sessionIds, now);
        sessionIds.forEach(this::forget);
    }

    /** Ends every session of the user (sign out everywhere; the token version ends the access tokens). */
    @Transactional
    public void endAllForUser(UUID userId) {
        sessions.revokeAllForUser(userId, clock.instant());
    }

    /** A refresh continued the session. */
    @Transactional
    public void touch(UUID sessionId, Instant expiresAt) {
        sessions.touch(sessionId, clock.instant(), expiresAt);
    }

    @Transactional
    public int deleteEndedBefore(Instant before) {
        return sessions.deleteEndedBefore(before);
    }

    private void forget(UUID sessionId) {
        cache.remove(sessionId);
        AfterCommit.run(() -> cache.remove(sessionId));
    }

    private record Cached(boolean active, Instant readAt) {
    }
}
