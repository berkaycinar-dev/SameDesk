package com.samedesk.backend.account;

import jakarta.validation.constraints.Size;

/** password: needed when the account has one; reauthToken (Google re-authentication) instead when it has none. */
public record DeleteAccountRequest(@Size(max = 128) String password, @Size(max = 128) String reauthToken) {
}
