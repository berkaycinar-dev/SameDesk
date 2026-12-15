package com.samedesk.backend.room;

import jakarta.validation.constraints.Size;

/** The body is optional. inviteCode is needed only for private rooms. */
public record JoinRoomRequest(@Size(max = 32) String inviteCode) {
}
