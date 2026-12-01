package com.samedesk.backend.race;

import com.samedesk.backend.room.RoomVisibility;

/** How long one race lasts before the scores start again. */
public enum RacePeriod {
    /** Public rooms: from midnight to midnight. */
    DAILY,
    /** Invite rooms: Monday 00:00 to the next Monday 00:00. */
    WEEKLY;

    public static RacePeriod of(RoomVisibility visibility) {
        return visibility == RoomVisibility.PRIVATE ? WEEKLY : DAILY;
    }
}
