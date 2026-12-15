package com.samedesk.backend.point;

import com.fasterxml.jackson.annotation.JsonRawValue;
import java.util.UUID;

/**
 * One line of GET /api/v1/leaderboard. Field names are fixed by contracts/openapi.yaml (LeaderboardEntry).
 * rank: 1 = leader, equal points share a rank (1, 1, 3). avatar: the stored avatar JSON object as is, or null.
 */
public record LeaderboardEntry(
        long rank,
        UUID userId,
        String username,
        @JsonRawValue String avatar,
        long points,
        long completedBlocks,
        long focusSeconds,
        boolean me) {
}
