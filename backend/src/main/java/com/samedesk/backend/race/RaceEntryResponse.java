package com.samedesk.backend.race;

import java.util.UUID;

/**
 * One line of the standings. Equal points share a rank (1, 1, 3).
 *
 * @param inside true when the person is in the room now (invite rooms also list members who are away)
 */
public record RaceEntryResponse(
        int rank,
        UUID userId,
        String username,
        long points,
        long focusMinutes,
        int pomodoros,
        long stopwatchBonuses,
        int commits,
        boolean inside,
        boolean me) {
}
