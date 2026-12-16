package com.samedesk.backend.account;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * currentPassword: needed when the account has a password. reauthToken: a Google re-authentication token, needed
 * instead when the account was opened with Google and has no password yet (it then sets its first password).
 */
public record ChangePasswordRequest(@Size(max = 128) String currentPassword,
                                    @Size(max = 128) String reauthToken,
                                    @NotBlank @Size(min = 8, max = 72) String newPassword) {
}
