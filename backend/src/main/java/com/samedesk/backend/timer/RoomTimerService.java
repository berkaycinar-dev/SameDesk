package com.samedesk.backend.timer;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.realtime.AfterCommit;
import com.samedesk.backend.realtime.RoomEventPublisher;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomVisibility;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A room's shared timer (W11). Only in a room whose owner chose it (rooms.shared_timer; otherwise 409
 * SHARED_TIMER_OFF). Everyone who may see the room reads it; only the owner sends commands (409 NOT_ROOM_OWNER).
 * A private room looks missing (404 ROOM_NOT_FOUND) to a non-member, as everywhere else.
 *
 * Same rules, command ids and versions as the personal timer ({@link TimerClock}, {@link TimerService}). Each change
 * goes to the room channel as ROOM_TIMER_CHANGED after the commit, so the people inside follow it at once. The shared
 * timer earns no points itself: each person's focus is counted by their own room session, which the site reports from
 * the shared timer.
 */
@Service
public class RoomTimerService {

    static final String SHARED_TIMER_OFF = "SHARED_TIMER_OFF";
    static final String NOT_ROOM_OWNER = "NOT_ROOM_OWNER";

    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomTimerRepository timers;
    private final TimerCommandRepository commands;
    private final RoomEventPublisher events;
    private final Clock clock;

    public RoomTimerService(RoomRepository rooms, RoomMemberRepository members, RoomTimerRepository timers,
                            TimerCommandRepository commands, RoomEventPublisher events, Clock clock) {
        this.rooms = rooms;
        this.members = members;
        this.timers = timers;
        this.commands = commands;
        this.events = events;
        this.clock = clock;
    }

    /** Reads the room's timer (an idle one the first time). A phase that ran out meanwhile is settled and announced. */
    @Transactional
    public TimerStateResponse get(UUID userId, UUID roomId) {
        Room room = visible(userId, rooms.findById(roomId));
        requireShared(room);
        Instant now = clock.instant();
        RoomTimer timer = lockOrCreate(roomId);
        settle(timer, now);
        return TimerStateResponse.of(timer, now);
    }

    /**
     * Applies the owner's command. A command id seen before returns its first result and changes nothing; a wrong
     * expectedVersion is 409 STALE_VERSION (nothing is saved).
     */
    @Transactional
    public TimerStateResponse execute(UUID userId, UUID roomId, TimerCommandRequest request) {
        // Share-locked, so an ownership transfer cannot slip between the owner check and the change.
        Room room = visible(userId, rooms.findByIdForShare(roomId));
        if (!room.getOwnerId().equals(userId)) {
            throw new BusinessRuleException(NOT_ROOM_OWNER, "Only the owner can run the room's shared timer.");
        }
        requireShared(room);
        Instant now = clock.instant();
        RoomTimer timer = lockOrCreate(roomId);

        TimerCommand done = commands.findByRoomIdAndCommandId(roomId, request.commandId()).orElse(null);
        if (done != null) {
            return TimerStateResponse.of(done, now);
        }

        settle(timer, now);
        if (timer.getVersion() != request.expectedVersion()) {
            throw new BusinessRuleException(TimerService.STALE_VERSION, "The timer changed. Read it again.");
        }
        TimerClock.Change change = timer.apply(request.type(), request.preset(), request.mode(), now);
        commands.save(new TimerCommand(userId, roomId, request.commandId(), request.type(), timer, now));
        publish(timer, change.name(), now);
        return TimerStateResponse.of(timer, now);
    }

    private Room visible(UUID userId, Optional<Room> found) {
        Room room = found
                .orElseThrow(() -> new NotFoundException("ROOM_NOT_FOUND", "Room not found."));
        if (room.getVisibility() == RoomVisibility.PRIVATE && !room.getOwnerId().equals(userId)
                && !members.existsByRoomIdAndUserId(room.getId(), userId)) {
            throw new NotFoundException("ROOM_NOT_FOUND", "Room not found.");
        }
        return room;
    }

    private static void requireShared(Room room) {
        if (!room.isSharedTimer()) {
            throw new BusinessRuleException(SHARED_TIMER_OFF, "This room has no shared timer; everyone uses their own.");
        }
    }

    private RoomTimer lockOrCreate(UUID roomId) {
        timers.insertIfAbsent(roomId, TimerPreset.DEFAULT.id(), TimerPreset.DEFAULT.focusSeconds());
        return timers.findByRoomIdForUpdate(roomId)
                .orElseThrow(() -> new IllegalStateException("Room timer row missing after insert"));
    }

    /** Settles what happened since the last look; announces it when something changed. */
    private void settle(RoomTimer timer, Instant now) {
        long before = timer.getVersion();
        timer.settle(now);
        if (timer.getVersion() != before) {
            publish(timer, RoomTimerEvent.SETTLED, now);
        }
    }

    private void publish(RoomTimer timer, String change, Instant now) {
        RoomTimerEvent event = RoomTimerEvent.of(timer, change, now);
        AfterCommit.run(() -> events.publish(timer.getRoomId().toString(), RoomTimerEvent.TYPE, event));
    }
}
