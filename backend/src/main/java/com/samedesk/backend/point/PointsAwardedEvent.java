package com.samedesk.backend.point;

import java.time.Instant;
import java.util.UUID;

/**
 * Payload of the personal POINTS_AWARDED event on /user/queue/points (contracts/stomp-messages.md). Sent after the
 * commit that saved the points; totalPoints and todayPoints already include them (same as GET /points/me then).
 */
public record PointsAwardedEvent(
        UUID pointEventId,
        String kind,
        int points,
        int basePoints,
        int bonusPoints,
        int focusSeconds,
        String preset,
        Instant earnedAt,
        long totalPoints,
        long todayPoints) {

    static final String TYPE = "POINTS_AWARDED";
}
