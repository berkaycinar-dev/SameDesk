package com.samedesk.backend.common.error;

/**
 * Thrown when a caller went over a request limit inside the app (for example login attempts per
 * email). Mapped to HTTP 429 with code RATE_LIMITED and a Retry-After header, the same answer the
 * per-IP filter gives.
 */
public class RateLimitedException extends RuntimeException {

    private final long retryAfterSeconds;

    public RateLimitedException(long retryAfterSeconds) {
        super("Too many requests. Try again in " + retryAfterSeconds + " seconds.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
