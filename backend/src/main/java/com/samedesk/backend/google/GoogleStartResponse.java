package com.samedesk.backend.google;

/**
 * A started Google sign-in. url: Google's sign-in page, the browser goes there. state: the same value is in the url;
 * the site keeps it in the tab and accepts Google's answer only when it comes back with this state.
 */
public record GoogleStartResponse(String url, String state) {
}
