package com.samedesk.backend.realtime;

import com.samedesk.backend.auth.AuthSessionService;
import com.samedesk.backend.auth.JwtConfig;
import com.samedesk.backend.auth.TokenVersions;
import com.samedesk.backend.room.RoomAccessChecker;
import java.security.Principal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.regex.Pattern;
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

    StompRoomAccess(JwtDecoder jwtDecoder, RoomAccessChecker rooms, TokenVersions versions,
                    AuthSessionService authSessions, Clock clock) {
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
            case CONNECT, STOMP -> connect(frame);
            case DISCONNECT -> { }
            case SUBSCRIBE -> {
                SessionIdentity identity = requireIdentity(frame.getSessionId());
                if (!StompUserEventPublisher.TIMER_SUBSCRIPTION.equals(frame.getDestination())
                        && !mayReceiveRoom(identity, frame.getDestination())) {
                    throw new AccessDeniedException("FORBIDDEN");
                }
            }
            case UNSUBSCRIBE -> requireIdentity(frame.getSessionId());
            default -> {
                requireIdentity(frame.getSessionId());
                throw new AccessDeniedException("FORBIDDEN");
            }
        }
        return message;
    }

    private void connect(StompHeaderAccessor frame) {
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
        frame.setUser(identity);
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
                && (isOwnTimerDelivery(sessionId, message) || mayReceiveRoom(identity, destination)) ? message : null;
    }

    private boolean isOwnTimerDelivery(String sessionId, Message<?> message) {
        // Spring resolves /user/queue/timers to a queue unique to this receiving session.
        // Require its original destination too; raw /queue subscriptions are never accepted.
        return (StompUserEventPublisher.TIMER_QUEUE + "-user" + sessionId)
                .equals(SimpMessageHeaderAccessor.getDestination(message.getHeaders()))
                && StompUserEventPublisher.TIMER_SUBSCRIPTION
                .equals(NativeMessageHeaderAccessor.getFirstNativeHeader(
                        SimpMessageHeaderAccessor.ORIGINAL_DESTINATION, message.getHeaders()));
    }

    private boolean mayReceiveRoom(SessionIdentity identity, String destination) {
        if (destination == null) {
            return false;
        }
        var match = ROOM_CHANNEL.matcher(destination);
        return match.matches() && rooms.canAccess(identity.userId(), UUID.fromString(match.group(1)));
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
    }

    private static BadCredentialsException unauthenticated() {
        return new BadCredentialsException("UNAUTHENTICATED");
    }

    private record SessionIdentity(UUID userId, Instant expiresAt, long tokenVersion, UUID authSessionId)
            implements Principal {
        @Override
        public String getName() {
            return userId.toString();
        }
    }
}
