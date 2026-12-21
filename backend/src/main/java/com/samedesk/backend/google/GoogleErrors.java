package com.samedesk.backend.google;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.ServiceUnavailableException;

/** Error codes of Google sign-in (contracts/openapi.yaml). All 409 except the two 503s. */
final class GoogleErrors {

    static final String NOT_CONFIGURED = "GOOGLE_NOT_CONFIGURED";
    static final String UNAVAILABLE = "GOOGLE_UNAVAILABLE";
    static final String STATE_INVALID = "GOOGLE_STATE_INVALID";
    static final String FAILED = "GOOGLE_SIGNIN_FAILED";
    static final String EMAIL_NOT_VERIFIED = "GOOGLE_EMAIL_NOT_VERIFIED";
    static final String EMAIL_IN_USE = "GOOGLE_EMAIL_IN_USE";
    static final String ALREADY_LINKED = "GOOGLE_ALREADY_LINKED";
    static final String ACCOUNT_IN_USE = "GOOGLE_ACCOUNT_IN_USE";
    static final String NOT_LINKED = "GOOGLE_NOT_LINKED";
    static final String ACCOUNT_MISMATCH = "GOOGLE_ACCOUNT_MISMATCH";
    static final String REAUTH_STALE = "GOOGLE_REAUTH_STALE";
    static final String PASSWORD_REQUIRED = "PASSWORD_REQUIRED";

    private GoogleErrors() {
    }

    static ServiceUnavailableException notConfigured() {
        return new ServiceUnavailableException(NOT_CONFIGURED, "Google sign-in is not set up on this server.");
    }

    static BusinessRuleException stateInvalid() {
        return new BusinessRuleException(STATE_INVALID, "The Google sign-in request is invalid or expired. Start again.");
    }

    static BusinessRuleException failed() {
        return new BusinessRuleException(FAILED, "Google did not confirm the sign-in. Try again.");
    }

    static BusinessRuleException conflict(String code, String message) {
        return new BusinessRuleException(code, message);
    }
}
