package com.samedesk.backend.account;

/**
 * What a one-time token is for (account_tokens.purpose, V18). The first three are e-mail links; GOOGLE_REAUTH (V35)
 * is handed out after a Google re-authentication and stands in for the password of an account that has none.
 */
public enum AccountTokenPurpose {
    PASSWORD_RESET,
    EMAIL_VERIFY,
    EMAIL_CHANGE,
    GOOGLE_REAUTH
}
