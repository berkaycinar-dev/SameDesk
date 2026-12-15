package com.samedesk.backend.user;

import java.time.Instant;
import tools.jackson.databind.JsonNode;

/** The stored document and when it was saved; {@code updatedAt} is null while nothing was saved ({@code {}}). */
public record PreferencesResponse(JsonNode preferences, Instant updatedAt) {
}
