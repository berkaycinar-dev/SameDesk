package com.samedesk.backend.auth;

import java.time.Instant;
import java.util.UUID;

/** One signed-in device. {@code current}: the session of the access token that asked. */
public record SessionResponse(UUID id, String device, Instant createdAt, Instant lastUsedAt, boolean current) {

    static SessionResponse from(AuthSession session, UUID currentSessionId) {
        return new SessionResponse(session.getId(), session.getDevice(), session.getCreatedAt(), session.getLastUsedAt(),
                session.getId().equals(currentSessionId));
    }
}
