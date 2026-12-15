package com.samedesk.backend.room;

/**
 * Matches InvitePreviewResponse in openapi.yaml: what someone holding an invite link sees before joining
 * (GET /rooms/invite/{code}, no sign-in needed). Only what deciding to join needs: no room id, owner, members or
 * description. memberCount and maxMembers tell whether a seat is free; commitBonusEnabled that joining needs a
 * linked GitHub account.
 */
public record InvitePreviewResponse(
        String name,
        String theme,
        long memberCount,
        int maxMembers,
        boolean raceEnabled,
        boolean commitBonusEnabled) {

    static InvitePreviewResponse of(Room room, long memberCount) {
        return new InvitePreviewResponse(room.getName(), room.getTheme(), memberCount, room.getMaxMembers(),
                room.isRaceEnabled(), room.isCommitBonusEnabled());
    }
}
