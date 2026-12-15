package com.samedesk.backend.race;

import java.util.UUID;

/**
 * One line of the standings. Equal points share a rank (1, 1, 3).
 *
 * @param displayName the name shown instead of the user name (set in the profile), null when not set; the same value
 *                    the room's presence list already shows to everyone in the room
 * @param inside true when the person is in the room now (invite rooms also list members who are away)
 */
public record RaceEntryResponse(
        int rank,
        UUID userId,
        String username,
        String displayName,
        long points,
        long focusMinutes,
        int pomodoros,
        long stopwatchBonuses,
        int commits,
        boolean inside,
        boolean me) {
}
