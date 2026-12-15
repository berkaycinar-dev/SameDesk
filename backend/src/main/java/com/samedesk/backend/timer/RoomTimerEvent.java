package com.samedesk.backend.timer;

import java.time.Instant;
import java.util.UUID;

/**
 * Payload of the ROOM_TIMER_CHANGED room event (contracts/stomp-messages.md): the room's shared timer as it is now, a
 * full snapshot (same fields as TimerStateResponse plus the room and what changed). Clients apply it when its version
 * is newer than theirs. change: STARTED, PAUSED, RESET (a command) or SETTLED (a pomodoro phase ran out, a stopwatch
 * run hit its limit). Times are server time; elapsedSeconds and remainingSeconds are as of serverTime.
 */
public record RoomTimerEvent(
        UUID roomId,
        String change,
        TimerMode mode,
        String preset,
        TimerPhase phase,
        TimerStatus status,
        Instant endsAt,
        int remainingSeconds,
        int totalSeconds,
        Instant startedAt,
        int elapsedSeconds,
        long version,
        int completedFocusBlocks,
        Instant serverTime) {

    public static final String TYPE = "ROOM_TIMER_CHANGED";
    static final String SETTLED = "SETTLED";

    static RoomTimerEvent of(RoomTimer t, String change, Instant now) {
        return new RoomTimerEvent(t.getRoomId(), change, t.getMode(), t.getPreset(), t.getPhase(), t.getStatus(),
                t.getEndsAt(), t.remainingAt(now), t.totalSeconds(), t.getStartedAt(), t.elapsedAt(now),
                t.getVersion(), t.getCompletedFocusBlocks(), now);
    }
}
