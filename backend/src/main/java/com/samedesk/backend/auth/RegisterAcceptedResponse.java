package com.samedesk.backend.auth;

/** 202 of POST /auth/register with private registration (R17): the same body for a new and a registered e-mail. */
public record RegisterAcceptedResponse(String status) {

    static final RegisterAcceptedResponse CHECK_EMAIL = new RegisterAcceptedResponse("CHECK_EMAIL");
}
