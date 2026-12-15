package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of the MEMBER_REMOVED room event: the owner removed a member from a private room
 * (DELETE /rooms/{roomId}/members/{userId}). The removed person no longer receives the room's channel; they hear
 * REMOVED_FROM_ROOM on their own queue (/user/queue/rooms) instead.
 */
public record MemberRemovedEvent(UUID roomId, UUID userId, String username, RoomRole role) {

    public static final String TYPE = "MEMBER_REMOVED";
}
