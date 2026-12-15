package com.samedesk.backend.feedback;

import java.time.Instant;
import java.util.UUID;

public record FeedbackResponse(UUID id, Instant createdAt) {
}
