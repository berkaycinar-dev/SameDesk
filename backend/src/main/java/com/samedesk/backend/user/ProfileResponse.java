package com.samedesk.backend.user;

import com.fasterxml.jackson.annotation.JsonRawValue;
import com.samedesk.backend.stats.BadgeResponse;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * The signed-in user's own profile (GET/PUT /users/me/profile). Matches ProfileResponse in openapi.yaml.
 * displayName / workingOn null: not set. updatedAt null: never saved (the defaults are shown); the site uses it to
 * move what an older version kept in the browser to the server once. badges: computed by the server (Y9); the
 * featured ones are shown only while earned.
 */
public record ProfileResponse(UUID userId, String username, String displayName, @JsonRawValue String avatar,
                              Instant createdAt, String bio, String accent, List<String> featuredBadges,
                              List<String> blockOrder, List<String> hiddenBlocks, String workingOn,
                              ProfileVisibility visibility, boolean githubLinked, Instant updatedAt,
                              List<BadgeResponse> badges) {
}
