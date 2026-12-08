package com.samedesk.backend.point;

import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Eligible when the user was inside a room (any room, one visit or several) for at least
 * {@code app.points.min-block-share} of the block: starting a long timer outside and walking in at the
 * last minute earns nothing, joining a few minutes late still counts.
 */
@Component
public class RoomSessionPointEligibility implements PointEligibility {

    private final RoomSessionRepository sessions;
    private final double minBlockShare;

    public RoomSessionPointEligibility(RoomSessionRepository sessions, PointProperties properties) {
        this.sessions = sessions;
        this.minBlockShare = Math.min(1, Math.max(0, properties.minBlockShare()));
    }

    @Override
    public boolean isEligible(UUID userId, Instant from, Instant to) {
        List<RoomSession> visits = sessions.findOverlapping(userId, from, to);
        if (visits.isEmpty()) {
            return false;
        }
        long required = (long) Math.ceil(Duration.between(from, to).getSeconds() * minBlockShare);
        return secondsInside(visits, from, to) >= required;
    }

    /**
     * Seconds of [from, to) covered by the visits, each second counted once (visits that overlap are not
     * added twice). An open visit counts up to {@code to}. Visits must be sorted by start.
     */
    static long secondsInside(List<RoomSession> visits, Instant from, Instant to) {
        long total = 0;
        Instant cursor = from; // everything before it is already counted
        for (RoomSession v : visits) {
            Instant start = v.getStartedAt().isAfter(cursor) ? v.getStartedAt() : cursor;
            Instant end = v.getEndedAt() == null || v.getEndedAt().isAfter(to) ? to : v.getEndedAt();
            if (end.isAfter(start)) {
                total += Duration.between(start, end).getSeconds();
                cursor = end;
            }
        }
        return total;
    }
}
