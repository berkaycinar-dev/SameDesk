package com.samedesk.backend.google;

import java.time.Instant;

/**
 * Who Google says signed in, read from a checked id_token.
 *
 * @param sub   Google's stable account id (never reused; the e-mail can change)
 * @param email the account's address in lower case, verified by Google (email_verified=true)
 * @param authTime when the person last signed in to Google (auth_time), null when Google did not send it
 */
public record GoogleIdentity(String sub, String email, Instant authTime) {

    public GoogleIdentity(String sub, String email) {
        this(sub, email, null);
    }
}
