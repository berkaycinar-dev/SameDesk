package com.samedesk.backend.realtime;

import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomSessionRepository;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.user.SimpSubscription;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * The lobby's periodic part: how many people are inside each public room. Only rooms whose count changed since
 * the last tick are sent (ROOM_COUNTS); a tick with no change sends nothing. Nothing is queried while nobody
 * listens, and the first tick after any new subscription sends every room that has people (the baseline is reset).
 * Room opened, changed and closed events are sent by the room service (RoomEventPublisher.publishLobby).
 */
@Component
class LobbyPublisher {

    static final String COUNTS = "ROOM_COUNTS";
    private static final Logger log = LoggerFactory.getLogger(LobbyPublisher.class);

    private final SimpUserRegistry users;
    private final RoomSessionRepository sessions;
    private final SimpMessagingTemplate messaging;
    private final Clock clock;
    /** Last sent count per room; a room missing here has 0 people. Only the scheduler thread touches it. */
    private Map<UUID, Long> sent = new HashMap<>();
    /** Lobby subscriptions seen on the last tick. Only the scheduler thread touches it. */
    private Set<SimpSubscription> listeners = Set.of();

    LobbyPublisher(SimpUserRegistry users, RoomSessionRepository sessions, SimpMessagingTemplate messaging,
                   Clock clock) {
        this.users = users;
        this.sessions = sessions;
        this.messaging = messaging;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${app.lobby.publish-interval-ms:5000}")
    void publishChanges() {
        Set<SimpSubscription> current = users.findSubscriptions(
                s -> StompRoomAccess.LOBBY_DESTINATION.equals(s.getDestination()));
        if (current.isEmpty()) {
            sent = new HashMap<>();
            listeners = Set.of();
            return;
        }
        // Someone subscribed since the last tick: forget the baseline so the first tick resends every room that
        // has people (a listener joining a quiet lobby would otherwise never get the initial counts).
        if (!listeners.containsAll(current)) {
            sent = new HashMap<>();
        }
        listeners = Set.copyOf(current);
        try {
            Map<UUID, Long> now = new HashMap<>();
            for (RoomMemberRepository.RoomCount c : sessions.countInsidePublicRooms()) {
                now.put(c.getRoomId(), c.getTotal());
            }
            List<RoomCount> changed = new ArrayList<>();
            now.forEach((room, total) -> {
                if (!total.equals(sent.get(room))) {
                    changed.add(new RoomCount(room, total));
                }
            });
            sent.forEach((room, total) -> {
                if (!now.containsKey(room)) {
                    changed.add(new RoomCount(room, 0));
                }
            });
            if (!changed.isEmpty()) {
                messaging.convertAndSend(StompRoomAccess.LOBBY_DESTINATION,
                        new StompRoomEventPublisher.LobbyEvent(1, UUID.randomUUID(), COUNTS,
                                clock.instant().toString(), new Counts(changed)));
            }
            sent = now;
        } catch (RuntimeException ex) {
            // Next tick compares against the same baseline again.
            log.warn("Lobby counts failed", ex);
        }
    }

    record RoomCount(UUID roomId, long insideCount) { }

    record Counts(List<RoomCount> rooms) { }
}
