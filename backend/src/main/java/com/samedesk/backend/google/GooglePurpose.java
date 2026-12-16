package com.samedesk.backend.google;

/** Why a Google sign-in was started (google_auth_requests.purpose, V35). */
public enum GooglePurpose {
    /** Signed out: sign in, or open a new account when no account has this Google account. */
    LOGIN,
    /** Signed in: link this Google account to the caller's account (their explicit request). */
    LINK,
    /** Signed in, account without a password: prove it is the owner before a sensitive change. */
    REAUTH
}
