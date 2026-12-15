package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of the ROOM_UPDATED room event: the owner changed the room's settings (PATCH /rooms/{roomId}). Carries the
 * new values, so clients inside redraw the theme, name and race without another request.
 */
public record RoomUpdatedEvent(UUID roomId, String name, String description, String theme, int maxMembers,
                               boolean raceEnabled, boolean commitBonusEnabled) {

    public static final String TYPE = "ROOM_UPDATED";

    static RoomUpdatedEvent of(Room room) {
        return new RoomUpdatedEvent(room.getId(), room.getName(), room.getDescription(), room.getTheme(),
                room.getMaxMembers(), room.isRaceEnabled(), room.isCommitBonusEnabled());
    }
}
