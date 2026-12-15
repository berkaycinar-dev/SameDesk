package com.samedesk.backend.account;

/** What a one-time e-mail link is for (account_tokens.purpose, V18). */
public enum AccountTokenPurpose {
    PASSWORD_RESET,
    EMAIL_VERIFY,
    EMAIL_CHANGE
}
