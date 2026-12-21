package com.samedesk.backend.google;

import jakarta.validation.constraints.Size;

/** Body of DELETE /users/me/google: the account's current password, like linking needs (rapor 2, 1.3). */
public record GoogleUnlinkRequest(@Size(max = 128) String currentPassword) {
}
