package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of the MEMBER_REMOVED room event: the owner kicked someone (DELETE /rooms/{roomId}/members/{userId}) or
 * banned them (POST /rooms/{roomId}/bans): a private room's member or someone inside a public room. The removed person no longer receives the room's channel; they hear
 * REMOVED_FROM_ROOM on their own queue (/user/queue/rooms) instead.
 */
public record MemberRemovedEvent(UUID roomId, UUID userId, String username, RoomRole role) {

    public static final String TYPE = "MEMBER_REMOVED";
}
