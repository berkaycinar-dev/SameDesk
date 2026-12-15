package com.samedesk.backend.stats;

import com.samedesk.backend.timer.TimerMode;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;

/**
 * Body of POST /api/v1/focus/solo: one stretch of focus outside a room, as the site's own timer saw it.
 * mode: the timer it ran on (null = POMODORO).
 */
public record SoloFocusRequest(
        @NotNull Instant startedAt,
        @NotNull Instant endedAt,
        TimerMode mode) {
}
