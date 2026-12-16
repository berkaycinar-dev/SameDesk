package com.samedesk.backend.google;

/**
 * A Google re-authentication passed. reauthToken stands in for the password once (password change, e-mail change,
 * account deletion) within expiresIn seconds.
 */
public record GoogleReauthResponse(String reauthToken, long expiresIn) {
}
