package com.samedesk.backend.realtime;

import com.samedesk.backend.auth.AuthSessionService;
import com.samedesk.backend.auth.JwtConfig;
import com.samedesk.backend.auth.TokenVersions;
import com.samedesk.backend.common.ratelimit.FixedWindowRateLimiter;
import com.samedesk.backend.common.ratelimit.RateLimiter;
import com.samedesk.backend.room.RoomAccessChecker;
import java.security.Principal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.messaging.support.NativeMessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

@Component
class StompRoomAccess implements ChannelInterceptor {

    /** Above this many entries, expired ones are dropped when a new one is added. */
    private static final int MAX_CACHED = 5000;
    /**
     * Subscriptions one connection may have open (the site uses about six) and connections one person may have open
     * (tabs and devices). Each costs memory on the server; the write limits do not cover WebSocket frames.
     */
    static final int MAX_SUBSCRIPTIONS = 50;
    static final int MAX_CONNECTIONS_PER_USER = 20;
    /** The lobby: public room events for every signed-in user (nothing private is ever sent on it). */
    static final String LOBBY_DESTINATION = "/topic/lobby";
    private static final String ROOM_PREFIX = "/topic/rooms/";
    private static final String EVENT_SUFFIX = "/events";
    private static final Pattern ROOM_CHANNEL = Pattern.compile(ROOM_PREFIX
            + "([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/(events|presence)");

    private final JwtDecoder jwtDecoder;
    private final RoomAccessChecker rooms;
    private final TokenVersions versions;
    private final AuthSessionService authSessions;
    private final Clock clock;
    private final ConcurrentMap<String, SessionIdentity> sessions = new ConcurrentHashMap<>();
    /** Open subscription ids per connection, for {@link #MAX_SUBSCRIPTIONS}. */
    private final ConcurrentMap<String, Set<String>> subscriptions = new ConcurrentHashMap<>();
    /**
     * Who may receive which room, kept briefly (R35). Every outgoing message asks for each receiving session; a
     * presence snapshot goes out every 2 seconds, so without this each delivery cost two database queries. Only
     * "yes" is kept (a person who just joined must not wait); it ends after {@link #accessTtl}, or at once when the
     * room reports MEMBER_LEFT or ROOM_DELETED ({@link #forgetRoom}).
     */
    private final ConcurrentMap<RoomKey, Instant> allowed = new ConcurrentHashMap<>();
    /**
     * Raised by every {@link #forgetRoom}. A delivery that asked the database while a room was being forgotten
     * must not put its (possibly old) "yes" back afterwards for another {@link #accessTtl}: a removed person would
     * keep getting the room's events for that long (rapor 2, 1.10).
     */
    private final AtomicLong forgets = new AtomicLong();
    private final Duration accessTtl;
    /**
     * Frames (CONNECT, SUBSCRIBE, UNSUBSCRIBE, ...; heartbeats do not count) one person may send in a minute, over
     * all their connections (rapor 2, 1.9). The site sends a handful per connection and room change; a client
     * flooding the inbound channel gets ERROR RATE_LIMITED and is disconnected. 0 = no limit.
     */
    private final int framesPerMinute;
    private final RateLimiter frameLimiter;

    /** Without the short-lived cache: every check asks the database. */
    StompRoomAccess(JwtDecoder jwtDecoder, RoomAccessChecker rooms, TokenVersions versions,
                    AuthSessionService authSessions, Clock clock) {
        this(jwtDecoder, rooms, versions, authSessions, clock, Duration.ZERO, 0);
    }

    @Autowired
    StompRoomAccess(JwtDecoder jwtDecoder, RoomAccessChecker rooms, TokenVersions versions,
                    AuthSessionService authSessions, Clock clock,
                    @Value("${app.websocket.access-cache-seconds:10}") long accessCacheSeconds,
                    @Value("${app.websocket.frames-per-minute:120}") int framesPerMinute) {
        this(jwtDecoder, rooms, versions, authSessions, clock, Duration.ofSeconds(Math.max(0, accessCacheSeconds)),
                framesPerMinute);
    }

    StompRoomAccess(JwtDecoder jwtDecoder, RoomAccessChecker rooms, TokenVersions versions,
                    AuthSessionService authSessions, Clock clock, Duration accessTtl) {
        this(jwtDecoder, rooms, versions, authSessions, clock, accessTtl, 0);
    }

    StompRoomAccess(JwtDecoder jwtDecoder, RoomAccessChecker rooms, TokenVersions versions,
                    AuthSessionService authSessions, Clock clock, Duration accessTtl, int framesPerMinute) {
        this.framesPerMinute = framesPerMinute;
        this.frameLimiter = new FixedWindowRateLimiter(clock, 60);
        this.accessTtl = accessTtl;
        this.jwtDecoder = jwtDecoder;
        this.rooms = rooms;
        this.versions = versions;
        this.authSessions = authSessions;
        this.clock = clock;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor frame = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (frame == null || frame.getCommand() == null) {
            return message;
        }

        switch (frame.getCommand()) {
            case CONNECT, STOMP -> countFrame(connect(frame));
            case DISCONNECT -> { }
            case SUBSCRIBE -> {
                SessionIdentity identity = requireIdentity(frame.getSessionId());
                countFrame(identity);
                if (UserQueue.bySubscription(frame.getDestination()) == null
                        && !LOBBY_DESTINATION.equals(frame.getDestination())
                        && !mayReceiveRoom(identity, frame.getDestination())) {
                    throw new AccessDeniedException("FORBIDDEN");
                }
                countSubscription(frame);
            }
            case UNSUBSCRIBE -> {
                countFrame(requireIdentity(frame.getSessionId()));
                Set<String> open = subscriptions.get(frame.getSessionId());
                if (open != null && frame.getSubscriptionId() != null) {
                    open.remove(frame.getSubscriptionId());
                }
            }
            default -> {
                countFrame(requireIdentity(frame.getSessionId()));
                throw new AccessDeniedException("FORBIDDEN");
            }
        }
        return message;
    }

    /** One more frame of this person; over {@link #framesPerMinute} the connection gets ERROR RATE_LIMITED. */
    private void countFrame(SessionIdentity identity) {
        if (framesPerMinute > 0 && frameLimiter.tryAcquire(identity.getName(), framesPerMinute) > 0) {
            throw new StompRateLimitedException();
        }
    }

    private void countSubscription(StompHeaderAccessor frame) {
        if (frame.getSubscriptionId() == null) {
            return; // the broker ignores a subscription without an id
        }
        Set<String> open = subscriptions.computeIfAbsent(frame.getSessionId(), id -> ConcurrentHashMap.newKeySet());
        open.add(frame.getSubscriptionId());
        if (open.size() > MAX_SUBSCRIPTIONS) {
            throw new AccessDeniedException("FORBIDDEN");
        }
    }

    private SessionIdentity connect(StompHeaderAccessor frame) {
        List<String> authorization = frame.removeNativeHeader(HttpHeaders.AUTHORIZATION);
        if (authorization == null || authorization.size() != 1
                || !authorization.getFirst().startsWith("Bearer ") || authorization.getFirst().length() == 7) {
            throw unauthenticated();
        }

        SessionIdentity identity;
        try {
            Jwt jwt = jwtDecoder.decode(authorization.getFirst().substring(7));
            if (jwt.getSubject() == null || jwt.getExpiresAt() == null) {
                throw unauthenticated();
            }
            Object version = jwt.getClaims().get("ver");
            identity = new SessionIdentity(UUID.fromString(jwt.getSubject()), jwt.getExpiresAt(),
                    version instanceof Number n ? n.longValue() : 0, JwtConfig.sessionId(jwt));
        } catch (JwtException | IllegalArgumentException ex) {
            throw unauthenticated();
        }

        String sessionId = frame.getSessionId();
        if (sessionId == null || !identity.expiresAt().isAfter(clock.instant())
                || sessions.putIfAbsent(sessionId, identity) != null) {
            throw unauthenticated();
        }
        // Counted after adding, so connections opened at the same moment cannot all pass.
        if (sessions.values().stream().filter(s -> s.userId().equals(identity.userId())).count()
                > MAX_CONNECTIONS_PER_USER) {
            sessions.remove(sessionId);
            throw new AccessDeniedException("FORBIDDEN");
        }
        frame.setUser(identity);
        return identity;
    }

    private SessionIdentity requireIdentity(String sessionId) {
        SessionIdentity identity = sessionId == null ? null : sessions.get(sessionId);
        if (!isValid(identity)) {
            throw unauthenticated();
        }
        return identity;
    }

    /**
     * The connection's token has not run out and was not revoked since CONNECT (sign out everywhere, password
     * change, account deletion raise the account's token version; signing out of one device ends its session).
     */
    private boolean isValid(SessionIdentity identity) {
        return identity != null && identity.expiresAt().isAfter(clock.instant())
                && versions.isCurrent(identity.userId(), identity.tokenVersion())
                && authSessions.isActive(identity.authSessionId());
    }

    Message<?> authorizeDelivery(Message<?> message) {
        if (SimpMessageHeaderAccessor.getMessageType(message.getHeaders()) != SimpMessageType.MESSAGE) {
            return message;
        }
        String sessionId = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
        SessionIdentity identity = sessionId == null ? null : sessions.get(sessionId);
        String destination = SimpMessageHeaderAccessor.getDestination(message.getHeaders());
        // Check the receiving session again. A subscription can outlive a token, its revocation or a membership.
        return isValid(identity)
                && (isOwnQueueDelivery(sessionId, message) || LOBBY_DESTINATION.equals(destination)
                        || mayReceiveRoom(identity, destination)) ? message : null;
    }

    private boolean isOwnQueueDelivery(String sessionId, Message<?> message) {
        // Spring resolves /user/queue/<name> to a queue unique to this receiving session.
        // Require its original destination too; raw /queue subscriptions are never accepted.
        UserQueue queue = UserQueue.bySubscription(NativeMessageHeaderAccessor.getFirstNativeHeader(
                SimpMessageHeaderAccessor.ORIGINAL_DESTINATION, message.getHeaders()));
        return queue != null && (queue.destination() + "-user" + sessionId)
                .equals(SimpMessageHeaderAccessor.getDestination(message.getHeaders()));
    }

    private boolean mayReceiveRoom(SessionIdentity identity, String destination) {
        if (destination == null) {
            return false;
        }
        var match = ROOM_CHANNEL.matcher(destination);
        if (!match.matches()) {
            return false;
        }
        UUID roomId = UUID.fromString(match.group(1));
        if (accessTtl.isZero()) {
            return rooms.canAccess(identity.userId(), roomId);
        }
        RoomKey key = new RoomKey(identity.userId(), roomId);
        Instant now = clock.instant();
        Instant until = allowed.get(key);
        if (until != null && until.isAfter(now)) {
            return true;
        }
        long seen = forgets.get();
        if (!rooms.canAccess(identity.userId(), roomId)) {
            allowed.remove(key);
            return false;
        }
        if (forgets.get() != seen) {
            // A room was forgotten while we asked: the answer may predate it. Ask once more, remember nothing.
            return rooms.canAccess(identity.userId(), roomId);
        }
        if (allowed.size() > MAX_CACHED) {
            allowed.values().removeIf(t -> !t.isAfter(now));
        }
        Instant remembered = now.plus(accessTtl);
        allowed.put(key, remembered);
        if (forgets.get() != seen) {
            // Forgotten between the check above and the put: take the put back (forgetRoom may have run before it).
            allowed.remove(key, remembered);
        }
        return true;
    }

    /** The room's membership changed (someone left or was removed, the room was deleted): ask the database again. */
    void forgetRoom(UUID roomId) {
        forgets.incrementAndGet();
        allowed.keySet().removeIf(k -> k.roomId().equals(roomId));
    }

    /** Open STOMP connections that passed CONNECT (the samedesk.stomp.connections metric). */
    int connectionCount() {
        return sessions.size();
    }

    static Optional<UUID> presenceRoom(String destination) {
        if (destination == null) {
            return Optional.empty();
        }
        var match = ROOM_CHANNEL.matcher(destination);
        return match.matches() && match.group(2).equals("presence")
                ? Optional.of(UUID.fromString(match.group(1))) : Optional.empty();
    }

    static String presenceDestination(UUID roomId) {
        return ROOM_PREFIX + roomId + "/presence";
    }

    static String eventDestination(UUID roomId) {
        return ROOM_PREFIX + roomId + EVENT_SUFFIX;
    }

    @EventListener
    void disconnected(SessionDisconnectEvent event) {
        sessions.remove(event.getSessionId());
        subscriptions.remove(event.getSessionId());
    }

    private static BadCredentialsException unauthenticated() {
        return new BadCredentialsException("UNAUTHENTICATED");
    }

    private record RoomKey(UUID userId, UUID roomId) { }

    private record SessionIdentity(UUID userId, Instant expiresAt, long tokenVersion, UUID authSessionId)
            implements Principal {
        @Override
        public String getName() {
            return userId.toString();
        }
    }
}
