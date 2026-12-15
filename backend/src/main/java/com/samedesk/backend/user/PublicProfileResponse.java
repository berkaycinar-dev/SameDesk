package com.samedesk.backend.user;

import com.fasterxml.jackson.annotation.JsonRawValue;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Someone's profile as another person sees it (GET /users/{username}); never the e-mail address or the visibility
 * setting. mine: it is the caller's own profile. Matches PublicProfileResponse in openapi.yaml.
 */
public record PublicProfileResponse(UUID userId, String username, String displayName, @JsonRawValue String avatar,
                                    Instant createdAt, String bio, String accent, List<String> featuredBadges,
                                    List<String> blockOrder, List<String> hiddenBlocks, String workingOn,
                                    boolean githubLinked, boolean mine) {
}
