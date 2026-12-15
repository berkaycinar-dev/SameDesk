package com.samedesk.backend.point;

import com.samedesk.backend.room.DeskAbsence;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Eligible when the user was at the desk for at least {@code app.points.min-block-share} of the block: inside a room
 * (any room, one visit or several) and not away from it (H8: status AWAY or BREAK, see
 * {@link RoomSession#isAwayFromDesk}). Starting a long timer outside and walking in at the last minute earns nothing,
 * neither does a timer left running while the person is marked away; joining a few minutes late or a short absence
 * still counts. {@code app.points.desk-rule=false} goes back to "inside a room" only.
 */
@Component
public class RoomSessionPointEligibility implements PointEligibility {

    private final RoomSessionRepository sessions;
    private final double minBlockShare;
    private final boolean deskRule;

    public RoomSessionPointEligibility(RoomSessionRepository sessions, PointProperties properties) {
        this(sessions, properties, true);
    }

    @Autowired
    public RoomSessionPointEligibility(RoomSessionRepository sessions, PointProperties properties,
                                       @Value("${app.points.desk-rule:true}") boolean deskRule) {
        this.sessions = sessions;
        this.minBlockShare = Math.min(1, Math.max(0, properties.minBlockShare()));
        this.deskRule = deskRule;
    }

    @Override
    public boolean isEligible(UUID userId, Instant from, Instant to) {
        List<RoomSession> visits = sessions.findOverlapping(userId, from, to);
        if (visits.isEmpty()) {
            return false;
        }
        long required = (long) Math.ceil(Duration.between(from, to).getSeconds() * minBlockShare);
        long counted = deskRule ? secondsCovered(atDesk(visits, to), from, to) : secondsInside(visits, from, to);
        return counted >= required;
    }

    /**
     * Seconds of [from, to) covered by the visits, each second counted once (visits that overlap are not
     * added twice). An open visit counts up to {@code to}. Visits must be sorted by start.
     */
    static long secondsInside(List<RoomSession> visits, Instant from, Instant to) {
        List<Instant[]> spans = new ArrayList<>();
        for (RoomSession v : visits) {
            spans.add(new Instant[] {v.getStartedAt(), end(v, to)});
        }
        return secondsCovered(spans, from, to);
    }

    /**
     * The stretches of the visits spent at the desk: each visit minus its finished absences and, for a visit still
     * open, minus the absence running now (status AWAY / BREAK since statusSince).
     */
    static List<Instant[]> atDesk(List<RoomSession> visits, Instant to) {
        List<Instant[]> out = new ArrayList<>();
        for (RoomSession v : visits) {
            List<Instant[]> away = new ArrayList<>();
            for (DeskAbsence a : v.getAbsences()) {
                away.add(new Instant[] {a.getStartedAt(), a.getEndedAt()});
            }
            if (v.isOpen() && RoomSession.isAwayFromDesk(v.getStatus())) {
                away.add(new Instant[] {v.getStatusSince(), to});
            }
            away.sort(Comparator.comparing(s -> s[0]));
            Instant cursor = v.getStartedAt();
            Instant visitEnd = end(v, to);
            for (Instant[] a : away) {
                if (a[0].isAfter(cursor)) {
                    out.add(new Instant[] {cursor, min(a[0], visitEnd)});
                }
                if (a[1].isAfter(cursor)) {
                    cursor = a[1];
                }
            }
            if (visitEnd.isAfter(cursor)) {
                out.add(new Instant[] {cursor, visitEnd});
            }
        }
        return out;
    }

    /** Seconds of [from, to) covered by the spans ([start, end) each), every second counted once. */
    static long secondsCovered(List<Instant[]> spans, Instant from, Instant to) {
        List<Instant[]> sorted = new ArrayList<>(spans);
        sorted.sort(Comparator.comparing(s -> s[0]));
        long total = 0;
        Instant cursor = from; // everything before it is already counted
        for (Instant[] s : sorted) {
            Instant start = s[0].isAfter(cursor) ? s[0] : cursor;
            Instant end = s[1].isAfter(to) ? to : s[1];
            if (end.isAfter(start)) {
                total += Duration.between(start, end).getSeconds();
                cursor = end;
            }
        }
        return total;
    }

    private static Instant end(RoomSession v, Instant to) {
        return v.getEndedAt() == null || v.getEndedAt().isAfter(to) ? to : v.getEndedAt();
    }

    private static Instant min(Instant a, Instant b) {
        return a.isBefore(b) ? a : b;
    }
}
