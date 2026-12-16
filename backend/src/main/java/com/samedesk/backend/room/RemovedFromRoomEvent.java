package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of REMOVED_FROM_ROOM on the removed person's /user/queue/rooms: which room, by name, to tell them, and
 * whether they were banned (cannot come back until the owner lifts it) or only kicked (may come back).
 */
public record RemovedFromRoomEvent(UUID roomId, String roomName, boolean banned) {

    public static final String TYPE = "REMOVED_FROM_ROOM";
}
