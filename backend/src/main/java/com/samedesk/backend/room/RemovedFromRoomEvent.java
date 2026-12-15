package com.samedesk.backend.room;

import java.util.UUID;

/** Payload of REMOVED_FROM_ROOM on the removed person's /user/queue/rooms: which room, by name, to tell them. */
public record RemovedFromRoomEvent(UUID roomId, String roomName) {

    public static final String TYPE = "REMOVED_FROM_ROOM";
}
