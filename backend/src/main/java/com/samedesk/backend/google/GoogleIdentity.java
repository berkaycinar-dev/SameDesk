package com.samedesk.backend.google;

/**
 * Who Google says signed in, read from a checked id_token.
 *
 * @param sub   Google's stable account id (never reused; the e-mail can change)
 * @param email the account's address in lower case, verified by Google (email_verified=true)
 */
public record GoogleIdentity(String sub, String email) {
}
