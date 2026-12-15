package com.samedesk.backend.user;

/** Matches UsernameAvailabilityResponse in openapi.yaml. */
public record UsernameAvailabilityResponse(String username, boolean available) {
}
