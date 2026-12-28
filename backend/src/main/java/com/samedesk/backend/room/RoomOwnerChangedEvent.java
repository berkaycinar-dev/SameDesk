package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of ROOM_OWNER_CHANGED on the own /user/queue/rooms of both the old and the new owner: the room changed
 * hands (PUT /rooms/{roomId}/owner). Reaches their tabs outside the room; people inside get ROOM_UPDATED. No invite
 * code: the new owner reads it with GET /rooms/{roomId}.
 */
public record RoomOwnerChangedEvent(UUID roomId, String roomName, UUID ownerId) {

    public static final String TYPE = "ROOM_OWNER_CHANGED";
}
