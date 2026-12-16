package com.samedesk.backend.room;

import java.time.Instant;
import java.util.UUID;

/** Matches RoomBan in openapi.yaml: one person banned from the room, for the owner's list. */
public record RoomBanResponse(UUID userId, String username, String displayName, Instant bannedAt) {

    static RoomBanResponse of(RoomBanRepository.BannedUser b) {
        return new RoomBanResponse(b.getUserId(), b.getUsername(), b.getDisplayName(), b.getBannedAt());
    }
}
