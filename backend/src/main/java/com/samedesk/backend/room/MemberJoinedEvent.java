package com.samedesk.backend.room;

import java.util.UUID;

/** Payload of the MEMBER_JOINED room event (see the "rooms" tag in openapi.yaml). displayName null: not set. */
public record MemberJoinedEvent(UUID roomId, UUID userId, String username, RoomRole role, String displayName) {

    public static final String TYPE = "MEMBER_JOINED";
}
