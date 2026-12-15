package com.samedesk.backend.realtime;

import com.samedesk.backend.room.MemberLeftEvent;
import com.samedesk.backend.room.MemberRemovedEvent;
import com.samedesk.backend.room.RoomDeletedEvent;
import java.time.Clock;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Primary;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
@Primary
class StompRoomEventPublisher implements RoomEventPublisher {

    private static final Logger log = LoggerFactory.getLogger(StompRoomEventPublisher.class);

    private final ApplicationEventPublisher events;
    private final SimpMessagingTemplate messaging;
    private final Clock clock;
    private final StompRoomAccess access;

    StompRoomEventPublisher(ApplicationEventPublisher events, SimpMessagingTemplate messaging, Clock clock,
                            StompRoomAccess access) {
        this.access = access;
        this.events = events;
        this.messaging = messaging;
        this.clock = clock;
    }

    @Override
    public void publish(String roomId, String eventType, Object payload) {
        events.publishEvent(new RoomEvent(1, UUID.randomUUID(), eventType, UUID.fromString(roomId),
                clock.instant().toString(), payload));
    }

    @Override
    public void publishLobby(String eventType, Object payload) {
        events.publishEvent(new LobbyEvent(1, UUID.randomUUID(), eventType, clock.instant().toString(), payload));
    }

    @TransactionalEventListener(fallbackExecution = true)
    void broadcastLobby(LobbyEvent event) {
        try {
            messaging.convertAndSend(StompRoomAccess.LOBBY_DESTINATION, event);
        } catch (MessagingException ex) {
            log.warn("Lobby event could not be broadcast: id={}, type={}", event.eventId(), event.type());
        }
    }

    @TransactionalEventListener(fallbackExecution = true)
    void broadcast(RoomEvent event) {
        if (MemberLeftEvent.TYPE.equals(event.type()) || MemberRemovedEvent.TYPE.equals(event.type())
                || RoomDeletedEvent.TYPE.equals(event.type())) {
            // Membership changed: no session may keep receiving on a remembered "yes" (StompRoomAccess).
            access.forgetRoom(event.roomId());
        }
        try {
            messaging.convertAndSend(StompRoomAccess.eventDestination(event.roomId()), event);
        } catch (MessagingException ex) {
            // The room transaction has committed. A delivery failure must not change its REST result.
            log.warn("Room event could not be broadcast: id={}, room={}, type={}",
                    event.eventId(), event.roomId(), event.type());
        }
    }

    /** Same envelope as a room event, without a room: the lobby is one channel for all public rooms. */
    record LobbyEvent(int schemaVersion, UUID eventId, String type, String occurredAt, Object payload) { }

    record RoomEvent(int schemaVersion, UUID eventId, String type, UUID roomId, String occurredAt, Object payload) { }
}
