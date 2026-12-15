package com.samedesk.backend.point;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * JSON of GET /api/v1/leaderboard. periodStart / resetsAt are null for ALL. mine is the caller's own line (also when
 * it is not on this page), null when the caller has no points in the period.
 */
public record LeaderboardResponse(
        String period,
        LocalDate periodStart,
        Instant resetsAt,
        List<LeaderboardEntry> items,
        int page,
        int size,
        long totalItems,
        int totalPages,
        LeaderboardEntry mine,
        Instant serverTime) {
}
