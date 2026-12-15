package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of the ROOM_UPDATED room event: the owner changed the room's settings (PATCH /rooms/{roomId}). Carries the
 * new values, so clients inside redraw the theme, name and race without another request. sharedTimer: the room
 * switched between everyone's own timer and the shared one (GET /rooms/{roomId}/timer).
 */
public record RoomUpdatedEvent(UUID roomId, String name, String description, String theme, int maxMembers,
                               boolean raceEnabled, boolean commitBonusEnabled, boolean sharedTimer) {

    /** Without the timer choice (tests). */
    public RoomUpdatedEvent(UUID roomId, String name, String description, String theme, int maxMembers,
                            boolean raceEnabled, boolean commitBonusEnabled) {
        this(roomId, name, description, theme, maxMembers, raceEnabled, commitBonusEnabled, false);
    }

    public static final String TYPE = "ROOM_UPDATED";

    static RoomUpdatedEvent of(Room room) {
        return new RoomUpdatedEvent(room.getId(), room.getName(), room.getDescription(), room.getTheme(),
                room.getMaxMembers(), room.isRaceEnabled(), room.isCommitBonusEnabled(), room.isSharedTimer());
    }
}
