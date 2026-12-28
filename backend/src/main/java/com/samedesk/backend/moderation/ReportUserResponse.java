package com.samedesk.backend.moderation;

import java.time.Instant;
import java.util.UUID;

public record ReportUserResponse(UUID id, Instant createdAt) {
}
