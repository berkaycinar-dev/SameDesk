package com.samedesk.backend.account;

/** What a mailed link was for: SIGNUP (verification) or EMAIL_CHANGE (new address confirmed). */
public record VerifyEmailResponse(String purpose) {

    public static final String SIGNUP = "SIGNUP";
    public static final String EMAIL_CHANGE = "EMAIL_CHANGE";
}
