package com.samedesk.backend.account;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** currentPassword: needed when the account has one; reauthToken (Google re-authentication) instead when it has none. */
public record ChangeEmailRequest(@NotBlank @Email @Size(max = 254) String newEmail,
                                 @Size(max = 128) String currentPassword,
                                 @Size(max = 128) String reauthToken) {
}
