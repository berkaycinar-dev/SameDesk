package com.samedesk.backend.moderation;

import java.time.Instant;
import java.util.UUID;

/** Someone the caller blocked. Only the user name: the display name is free text the caller chose not to see. */
public record BlockedUserResponse(UUID userId, String username, Instant blockedAt) {
}
