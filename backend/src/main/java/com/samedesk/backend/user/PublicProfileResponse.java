package com.samedesk.backend.user;

import com.fasterxml.jackson.annotation.JsonRawValue;
import com.samedesk.backend.stats.BadgeResponse;
import com.samedesk.backend.stats.StatsResponse;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Someone's profile as another person sees it (GET /users/{username}); never the e-mail address or the visibility
 * setting. mine: it is the caller's own profile. featuredBadges: only earned ones. badges: computed by the server.
 * stats: the last 182 days (calendar, streaks, totals); null when the owner hides both the stats and the calendar
 * block. Matches PublicProfileResponse in openapi.yaml.
 */
public record PublicProfileResponse(UUID userId, String username, String displayName, @JsonRawValue String avatar,
                                    Instant createdAt, String bio, String accent, List<String> featuredBadges,
                                    List<String> blockOrder, List<String> hiddenBlocks, String workingOn,
                                    boolean githubLinked, boolean mine, List<BadgeResponse> badges,
                                    StatsResponse stats) {
}
