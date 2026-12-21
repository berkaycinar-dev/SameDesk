package com.samedesk.backend.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.samedesk.backend.auth.TokenVersions;
import com.samedesk.backend.room.RoomAccessChecker;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.access.AccessDeniedException;

class StompRoomAccessTest {

    private static final String SESSION_ID = "existing-connection";
    private static final Instant NOW = Instant.parse("2026-11-09T12:00:00Z");
    private static final Instant EXPIRY = NOW.plusSeconds(900);
    private static final UUID USER_ID = UUID.randomUUID();
    private static final UUID ROOM_ID = UUID.randomUUID();
    private static final UUID AUTH_SESSION_ID = UUID.randomUUID();

    private final Clock clock = mock(Clock.class);
    private final RoomAccessChecker rooms = mock(RoomAccessChecker.class);
    private final JwtDecoder jwtDecoder = mock(JwtDecoder.class);
    private final TokenVersions versions = mock(TokenVersions.class);
    private final com.samedesk.backend.auth.AuthSessionService authSessions =
            mock(com.samedesk.backend.auth.AuthSessionService.class);
    private final StompRoomAccess access = new StompRoomAccess(jwtDecoder, rooms, versions, authSessions, clock);

    @BeforeEach
    void subscribeAsMember() {
        when(clock.instant()).thenReturn(NOW);
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(true);
        when(versions.isCurrent(USER_ID, 2)).thenReturn(true);
        when(authSessions.isActive(AUTH_SESSION_ID)).thenReturn(true);
        when(jwtDecoder.decode("test-token")).thenReturn(Jwt.withTokenValue("test-token")
                .header("alg", "HS256").subject(USER_ID.toString()).expiresAt(EXPIRY).claim("ver", 2)
                .claim("sid", AUTH_SESSION_ID.toString()).build());

        StompHeaderAccessor connect = StompHeaderAccessor.create(StompCommand.CONNECT);
        connect.setSessionId(SESSION_ID);
        connect.setNativeHeader("Authorization", "Bearer test-token");
        connect.setLeaveMutable(true);
        access.preSend(MessageBuilder.createMessage(new byte[0], connect.getMessageHeaders()), null);
        assertThat(connect.getNativeHeader("Authorization")).isNull();

        StompHeaderAccessor subscribe = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        subscribe.setSessionId(SESSION_ID);
        subscribe.setDestination(StompRoomAccess.eventDestination(ROOM_ID));
        access.preSend(MessageBuilder.createMessage(new byte[0], subscribe.getMessageHeaders()), null);
    }

    @Test
    void stopsDeliveryOnExistingSubscriptionWhenTokenExpires() {
        Message<?> event = roomEvent();
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        when(clock.instant()).thenReturn(EXPIRY);

        assertThat(access.authorizeDelivery(event)).isNull();
    }

    @Test
    void roomAccessIsRememberedBrieflyAndForgottenWhenMembershipChanges() {
        StompRoomAccess cached = new StompRoomAccess(jwtDecoder, rooms, versions, authSessions, clock,
                java.time.Duration.ofSeconds(10));
        connectAndSubscribe(cached);
        Message<?> event = roomEvent();
        org.mockito.Mockito.clearInvocations(rooms);

        for (int i = 0; i < 5; i++) {
            assertThat(cached.authorizeDelivery(event)).isSameAs(event);
        }
        // Remembered: no further database question inside the window.
        org.mockito.Mockito.verifyNoInteractions(rooms);

        // The room says someone left: the next delivery asks again and is refused.
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        cached.forgetRoom(ROOM_ID);
        assertThat(cached.authorizeDelivery(event)).isNull();

        // Joined again: a "no" was never remembered.
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(true);
        assertThat(cached.authorizeDelivery(event)).isSameAs(event);
    }

    @Test
    void aYesReadWhileTheRoomIsForgottenIsNotRememberedAfterIt() {
        // rapor 2, 1.10: the owner removes someone while a delivery to them is asking the database
        StompRoomAccess cached = new StompRoomAccess(jwtDecoder, rooms, versions, authSessions, clock,
                java.time.Duration.ofSeconds(10));
        connectAndSubscribe(cached);
        cached.forgetRoom(ROOM_ID); // start from an empty cache
        Message<?> event = roomEvent();
        java.util.concurrent.atomic.AtomicBoolean removed = new java.util.concurrent.atomic.AtomicBoolean();
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenAnswer(inv -> {
            if (removed.compareAndSet(false, true)) {
                cached.forgetRoom(ROOM_ID); // MEMBER_REMOVED arrives mid-check; this read predates it
                return true;
            }
            return false; // committed: no longer a member
        });

        assertThat(cached.authorizeDelivery(event)).as("asked again").isNull();
        assertThat(cached.authorizeDelivery(event)).as("nothing remembered").isNull();
    }

    @Test
    void roomAccessIsAskedAgainAfterTheWindow() {
        StompRoomAccess cached = new StompRoomAccess(jwtDecoder, rooms, versions, authSessions, clock,
                java.time.Duration.ofSeconds(10));
        connectAndSubscribe(cached);
        Message<?> event = roomEvent();
        assertThat(cached.authorizeDelivery(event)).isSameAs(event);

        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        when(clock.instant()).thenReturn(NOW.plusSeconds(11));
        assertThat(cached.authorizeDelivery(event)).isNull();
    }

    @Test
    void framesOverThePersonsMinuteLimitAreRefusedOverAllConnections() {
        // rapor 2, 1.9: 3 frames a minute; CONNECT and SUBSCRIBE count, heartbeats do not
        StompRoomAccess limited = new StompRoomAccess(jwtDecoder, rooms, versions, authSessions, clock,
                java.time.Duration.ZERO, 3);
        connectAndSubscribe(limited); // 2 frames
        StompHeaderAccessor heartbeat = StompHeaderAccessor.createForHeartbeat();
        heartbeat.setSessionId(SESSION_ID);
        for (int i = 0; i < 10; i++) {
            limited.preSend(MessageBuilder.createMessage(new byte[0], heartbeat.getMessageHeaders()), null);
        }
        StompHeaderAccessor second = StompHeaderAccessor.create(StompCommand.CONNECT);
        second.setSessionId("second-tab");
        second.setNativeHeader("Authorization", "Bearer test-token");
        second.setLeaveMutable(true);
        limited.preSend(MessageBuilder.createMessage(new byte[0], second.getMessageHeaders()), null); // 3rd

        StompHeaderAccessor flood = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        flood.setSessionId("second-tab");
        flood.setSubscriptionId("s2");
        flood.setDestination(StompRoomAccess.LOBBY_DESTINATION);
        assertThatThrownBy(() -> limited.preSend(MessageBuilder.createMessage(new byte[0], flood.getMessageHeaders()), null))
                .isInstanceOf(StompRateLimitedException.class);

        when(clock.instant()).thenReturn(NOW.plusSeconds(60));
        assertThat(limited.preSend(MessageBuilder.createMessage(new byte[0], flood.getMessageHeaders()), null)).isNotNull();
    }

    private void connectAndSubscribe(StompRoomAccess target) {
        StompHeaderAccessor connect = StompHeaderAccessor.create(StompCommand.CONNECT);
        connect.setSessionId(SESSION_ID);
        connect.setNativeHeader("Authorization", "Bearer test-token");
        connect.setLeaveMutable(true);
        target.preSend(MessageBuilder.createMessage(new byte[0], connect.getMessageHeaders()), null);
        StompHeaderAccessor subscribe = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        subscribe.setSessionId(SESSION_ID);
        subscribe.setDestination(StompRoomAccess.eventDestination(ROOM_ID));
        target.preSend(MessageBuilder.createMessage(new byte[0], subscribe.getMessageHeaders()), null);
    }

    @Test
    void stopsDeliveryAndRefusesFramesWhenTheTokenIsRevoked() {
        Message<?> event = roomEvent();
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        // Sign out everywhere / password change raised the account's token version.
        when(versions.isCurrent(USER_ID, 2)).thenReturn(false);

        assertThat(access.authorizeDelivery(event)).isNull();
        assertThatThrownBy(() -> subscribe(StompRoomAccess.eventDestination(ROOM_ID)))
                .isInstanceOf(org.springframework.security.authentication.BadCredentialsException.class);
    }

    @Test
    void stopsDeliveryWhenTheDeviceWasSignedOut() {
        Message<?> event = roomEvent();
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        // "Sign out of this device" ended the session the connection's token belongs to.
        when(authSessions.isActive(AUTH_SESSION_ID)).thenReturn(false);

        assertThat(access.authorizeDelivery(event)).isNull();
    }

    @Test
    void stopsDeliveryOnExistingSubscriptionWhenMembershipIsRevoked() {
        Message<?> event = roomEvent();
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);

        assertThat(access.authorizeDelivery(event)).isNull();
    }

    @Test
    void presenceDeliveryChecksTokenAndCurrentMembership() {
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        headers.setSessionId(SESSION_ID);
        headers.setDestination(StompRoomAccess.presenceDestination(ROOM_ID));
        Message<?> snapshot = MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
        assertThat(access.authorizeDelivery(snapshot)).isSameAs(snapshot);

        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        assertThat(access.authorizeDelivery(snapshot)).isNull();

        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(true);
        when(clock.instant()).thenReturn(EXPIRY);
        assertThat(access.authorizeDelivery(snapshot)).isNull();
    }

    @Test
    void personalTimerSubscriptionNeedsNoRoomMembership() {
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        subscribe("/user/queue/timers");
        Message<?> event = timerEvent(SESSION_ID, "/user/queue/timers");
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        when(clock.instant()).thenReturn(EXPIRY);
        assertThat(access.authorizeDelivery(event)).isNull();
    }

    @Test
    void personalPointsQueueIsOpenLikeTheTimerQueue() {
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        subscribe("/user/queue/points");
        Message<?> event = queueEvent("/queue/points", SESSION_ID, "/user/queue/points");
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        // A points delivery must arrive on the points queue of this session, not under another queue's name.
        assertThat(access.authorizeDelivery(queueEvent("/queue/timers", SESSION_ID, "/user/queue/points"))).isNull();
        assertThat(access.authorizeDelivery(queueEvent("/queue/points", "another-session", "/user/queue/points")))
                .isNull();
    }

    @Test
    void personalRoomsQueueReachesSomeoneWhoLostTheRoom() {
        // Removed from a private room: the room channel is closed to them, their own queue is not.
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        subscribe("/user/queue/rooms");
        Message<?> event = queueEvent("/queue/rooms", SESSION_ID, "/user/queue/rooms");
        assertThat(access.authorizeDelivery(event)).isSameAs(event);
        assertThat(access.authorizeDelivery(queueEvent("/queue/rooms", "another-session", "/user/queue/rooms")))
                .isNull();
    }

    @Test
    void lobbyIsOpenToEverySignedInUserWithoutRoomMembership() {
        when(rooms.canAccess(USER_ID, ROOM_ID)).thenReturn(false);
        subscribe("/topic/lobby");
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        headers.setSessionId(SESSION_ID);
        headers.setDestination("/topic/lobby");
        Message<?> event = MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
        assertThat(access.authorizeDelivery(event)).isSameAs(event);

        // A revoked or expired token stops lobby delivery like any other channel.
        when(clock.instant()).thenReturn(EXPIRY);
        assertThat(access.authorizeDelivery(event)).isNull();
        assertThatThrownBy(() -> subscribe("/topic/lobby"))
                .isInstanceOf(org.springframework.security.authentication.BadCredentialsException.class);
    }

    @Test
    void lobbyLookalikesAreRefused() {
        for (String destination : new String[] {"/topic/lobby/x", "/topic/lobby/events", "/topic/*", "/topic/**",
                "/topic/lobbyx", "/topic/Lobby", "/topic/rooms/*/events"}) {
            assertThatThrownBy(() -> subscribe(destination)).isInstanceOf(AccessDeniedException.class);
        }
    }

    @Test
    void rejectsRawQueuesUserIdsWildcardsAndOtherPersonalChannels() {
        for (String destination : new String[] {"/queue/timers", "/queue/points", "/queue/timers-user" + SESSION_ID,
                "/user/" + USER_ID + "/queue/timers", "/user/queue/**", "/user/queue/notifications"}) {
            assertThatThrownBy(() -> subscribe(destination)).isInstanceOf(AccessDeniedException.class);
        }
    }

    @Test
    void personalDeliveryRequiresTheReceivingSessionsQueueAndOriginalDestination() {
        assertThat(access.authorizeDelivery(timerEvent("another-session", "/user/queue/timers"))).isNull();
        assertThat(access.authorizeDelivery(timerEvent(SESSION_ID, null))).isNull();
        assertThat(access.authorizeDelivery(timerEvent(SESSION_ID, "/user/queue/notifications"))).isNull();
    }

    @Test
    void oneConnectionMayHoldOnlySoManySubscriptions() {
        for (int i = 0; i < StompRoomAccess.MAX_SUBSCRIPTIONS; i++) {
            subscribe("/topic/lobby", "sub-" + i);
        }
        assertThatThrownBy(() -> subscribe("/topic/lobby", "one-more")).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void endedAndRepeatedSubscriptionsDoNotAddUp() {
        for (int i = 0; i < StompRoomAccess.MAX_SUBSCRIPTIONS * 3; i++) {
            subscribe("/topic/lobby", "sub-" + i);
            subscribe("/topic/lobby", "sub-" + i);
            StompHeaderAccessor end = StompHeaderAccessor.create(StompCommand.UNSUBSCRIBE);
            end.setSessionId(SESSION_ID);
            end.setSubscriptionId("sub-" + i);
            access.preSend(MessageBuilder.createMessage(new byte[0], end.getMessageHeaders()), null);
        }
    }

    @Test
    void onePersonMayHoldOnlySoManyConnections() {
        // One is open already (subscribeAsMember).
        for (int i = 1; i < StompRoomAccess.MAX_CONNECTIONS_PER_USER; i++) {
            connect("connection-" + i);
        }
        assertThatThrownBy(() -> connect("one-more")).isInstanceOf(AccessDeniedException.class);
        assertThat(access.connectionCount()).isEqualTo(StompRoomAccess.MAX_CONNECTIONS_PER_USER);
    }

    private void connect(String sessionId) {
        StompHeaderAccessor frame = StompHeaderAccessor.create(StompCommand.CONNECT);
        frame.setSessionId(sessionId);
        frame.setNativeHeader("Authorization", "Bearer test-token");
        frame.setLeaveMutable(true);
        access.preSend(MessageBuilder.createMessage(new byte[0], frame.getMessageHeaders()), null);
    }

    private void subscribe(String destination, String id) {
        StompHeaderAccessor frame = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        frame.setSessionId(SESSION_ID);
        frame.setSubscriptionId(id);
        frame.setDestination(destination);
        access.preSend(MessageBuilder.createMessage(new byte[0], frame.getMessageHeaders()), null);
    }

    private void subscribe(String destination) {
        StompHeaderAccessor frame = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        frame.setSessionId(SESSION_ID);
        frame.setDestination(destination);
        access.preSend(MessageBuilder.createMessage(new byte[0], frame.getMessageHeaders()), null);
    }

    private Message<?> timerEvent(String queueSession, String originalDestination) {
        return queueEvent("/queue/timers", queueSession, originalDestination);
    }

    private Message<?> queueEvent(String queue, String queueSession, String originalDestination) {
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        headers.setSessionId(SESSION_ID);
        headers.setDestination(queue + "-user" + queueSession);
        headers.setNativeHeader(SimpMessageHeaderAccessor.ORIGINAL_DESTINATION, originalDestination);
        return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
    }

    private Message<?> roomEvent() {
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        headers.setSessionId(SESSION_ID);
        headers.setDestination(StompRoomAccess.eventDestination(ROOM_ID));
        return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
    }
}
