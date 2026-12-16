package com.samedesk.backend.google;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * Starts a Google sign-in for the signed-in user. purpose LINK (link a Google account; an account with a password
 * confirms it with currentPassword) or REAUTH (account without a password: prove it before a sensitive change).
 */
public record GoogleUserStartRequest(@NotNull GooglePurpose purpose, @Size(max = 128) String currentPassword) {
}
