package com.samedesk.backend.realtime;

/** A connection sent more STOMP frames than its person may in a minute; answered with ERROR RATE_LIMITED. */
class StompRateLimitedException extends RuntimeException {

    StompRateLimitedException() {
        super("RATE_LIMITED", null, false, false);
    }
}
