package com.samedesk.backend.timer;

import java.time.Duration;
import java.time.Instant;

/**
 * Matches TimerStateResponse in openapi.yaml (the person's own timer and a room's shared timer).
 * POMODORO: endsAt / remainingSeconds / totalSeconds. STOPWATCH: startedAt (while RUNNING) and elapsedSeconds (as of
 * serverTime); endsAt is null and remainingSeconds is the preset's focus length.
 */
public record TimerStateResponse(
        String preset,
        TimerPhase phase,
        TimerStatus status,
        Instant endsAt,
        int remainingSeconds,
        int totalSeconds,
        long version,
        int completedFocusBlocks,
        Instant serverTime,
        TimerMode mode,
        Instant startedAt,
        int elapsedSeconds) {

    static TimerStateResponse of(TimerClock s, Instant now) {
        return new TimerStateResponse(s.getPreset(), s.getPhase(), s.getStatus(), s.getEndsAt(),
                s.remainingAt(now), s.totalSeconds(), s.getVersion(), s.getCompletedFocusBlocks(), now,
                s.getMode(), s.getStartedAt(), s.elapsedAt(now));
    }

    /** The answer to a command id that was already applied: the state it produced. */
    static TimerStateResponse of(TimerCommand c, Instant now) {
        boolean running = c.getStatus() == TimerStatus.RUNNING;
        boolean stopwatch = c.getMode() == TimerMode.STOPWATCH;
        int remaining = running && !stopwatch
                ? (int) Math.max(0, (Duration.between(now, c.getEndsAt()).toMillis() + 999) / 1000)
                : c.getRemainingSeconds();
        int elapsed = !stopwatch ? 0
                : running ? c.getElapsedSeconds() + TimerClock.runSeconds(c.getStartedAt(), now) : c.getElapsedSeconds();
        return new TimerStateResponse(c.getPreset(), c.getPhase(), c.getStatus(), c.getEndsAt(), remaining,
                TimerPreset.of(c.getPreset()).seconds(c.getPhase()), c.getResultingVersion(),
                c.getCompletedFocusBlocks(), now, c.getMode(), c.getStartedAt(), elapsed);
    }
}
