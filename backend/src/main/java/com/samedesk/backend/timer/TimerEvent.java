package com.samedesk.backend.timer;

import java.time.Instant;
import java.util.UUID;

/**
 * Payload of the personal TIMER_* events (see contracts/stomp-messages.md).
 * For TIMER_FINISHED, {@code phase} is the phase that ended and {@code endsAt} is when it ended.
 * mode: POMODORO or STOPWATCH (a stopwatch has no endsAt and never finishes by itself).
 */
public record TimerEvent(
        UUID userId,
        String preset,
        TimerPhase phase,
        Instant endsAt,
        int remainingSeconds,
        long version,
        Instant occurredAt,
        TimerMode mode) {

    /** A pomodoro event (tests). */
    public TimerEvent(UUID userId, String preset, TimerPhase phase, Instant endsAt, int remainingSeconds, long version,
                      Instant occurredAt) {
        this(userId, preset, phase, endsAt, remainingSeconds, version, occurredAt, TimerMode.POMODORO);
    }

    public static final String STARTED = "TIMER_STARTED";
    public static final String PAUSED = "TIMER_PAUSED";
    public static final String RESET = "TIMER_RESET";
    public static final String FINISHED = "TIMER_FINISHED";
}
