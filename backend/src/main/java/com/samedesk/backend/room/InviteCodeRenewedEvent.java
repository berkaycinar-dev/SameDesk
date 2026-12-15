package com.samedesk.backend.room;

import java.util.UUID;

/**
 * Payload of INVITE_CODE_RENEWED on the owner's own /user/queue/rooms: the owner renewed the invite code
 * (POST /rooms/{roomId}/invite-code), so the owner's other tabs and devices show the new one. Members never get it:
 * only the owner sees the code.
 */
public record InviteCodeRenewedEvent(UUID roomId, String inviteCode) {

    public static final String TYPE = "INVITE_CODE_RENEWED";
}
