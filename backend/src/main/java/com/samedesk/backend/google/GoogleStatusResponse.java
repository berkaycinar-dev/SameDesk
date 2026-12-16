package com.samedesk.backend.google;

/** GET /auth/google: is "Sign in with Google" set up on this server? The site shows the button only when true. */
public record GoogleStatusResponse(boolean enabled) {
}
