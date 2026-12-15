package com.samedesk.backend.timer;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.UUID;

/**
 * Matches TimerCommandRequest in openapi.yaml. preset is needed only for SET_PRESET, mode only for SET_MODE.
 * The same body drives the personal timer and a room's shared timer.
 */
public record TimerCommandRequest(
        @NotNull UUID commandId,
        @NotNull @PositiveOrZero Long expectedVersion,
        @NotNull TimerCommandType type,
        @Size(max = 20) String preset,
        TimerMode mode) {

    /** Without the mode (older clients, tests). */
    public TimerCommandRequest(UUID commandId, Long expectedVersion, TimerCommandType type, String preset) {
        this(commandId, expectedVersion, type, preset, null);
    }
}
