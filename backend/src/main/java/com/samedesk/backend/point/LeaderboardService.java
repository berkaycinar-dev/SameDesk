package com.samedesk.backend.point;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Site-wide leaderboard (R6, R38): everyone's points from finished focus blocks (the same points as GET /points/me),
 * per day, week (Monday), month or all time, in app.points.day-zone. Read from the running totals of V23: a page is
 * one index range, a rank is a count over the same index, so the cost does not grow with the number of point events.
 * The room race (/rooms/{id}/race) is a separate, per-room score.
 */
@Service
public class LeaderboardService {

    static final int DEFAULT_PAGE_SIZE = 20;
    static final int MAX_PAGE_SIZE = 100;
    static final String ALL = "ALL";

    private final PointTotalsRepository totals;
    private final PointProperties properties;
    private final Clock clock;

    public LeaderboardService(PointTotalsRepository totals, PointProperties properties, Clock clock) {
        this.totals = totals;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * @param periodName day, week, month or all (any case); anything else is 400
     * @param page       zero-based; below 0 becomes 0
     * @param size       clamped into 1..100
     */
    @Transactional(readOnly = true)
    public LeaderboardResponse leaderboard(UUID me, String periodName, int page, int size) {
        String name = periodName == null ? "WEEK" : periodName.trim().toUpperCase(Locale.ROOT);
        PointPeriod period = parse(name);
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);

        Instant now = clock.instant();
        ZoneId zone = ZoneId.of(properties.dayZone());
        LocalDate start = period == null ? null : period.start(now.atZone(zone).toLocalDate());
        Instant resetsAt = period == null ? null : period.next(start).atStartOfDay(zone).toInstant();

        long total = totals.count(period, start);
        long offset = (long) safePage * safeSize;
        List<LeaderboardEntry> items = offset >= total ? List.of()
                : ranked(totals.page(period, start, (int) Math.min(offset, Integer.MAX_VALUE), safeSize),
                        period, start, offset, me);
        LeaderboardEntry mine = totals.find(period, start, me)
                .map(r -> entry(totals.countAbove(period, start, r.points()) + 1, r, me))
                .orElse(null);
        int totalPages = (int) ((total + safeSize - 1) / safeSize);
        return new LeaderboardResponse(period == null ? ALL : period.name(), start, resetsAt, items, safePage,
                safeSize, total, totalPages, mine, now);
    }

    /**
     * Ranks of one page: the first row's rank is counted, the next ones follow from the order (same points = same
     * rank, otherwise the row's position + 1).
     */
    private List<LeaderboardEntry> ranked(List<PointTotalsRepository.Row> rows, PointPeriod period, LocalDate start,
                                          long offset, UUID me) {
        List<LeaderboardEntry> out = new ArrayList<>(rows.size());
        long rank = 0;
        long previousPoints = -1;
        for (int i = 0; i < rows.size(); i++) {
            PointTotalsRepository.Row r = rows.get(i);
            if (i == 0) {
                rank = totals.countAbove(period, start, r.points()) + 1;
            } else if (r.points() != previousPoints) {
                rank = offset + i + 1;
            }
            previousPoints = r.points();
            out.add(entry(rank, r, me));
        }
        return out;
    }

    private static LeaderboardEntry entry(long rank, PointTotalsRepository.Row r, UUID me) {
        return new LeaderboardEntry(rank, r.userId(), r.username(), r.avatar(), r.points(), r.blocks(),
                r.focusSeconds(), r.userId().equals(me));
    }

    /** null = all time. */
    private static PointPeriod parse(String name) {
        if (ALL.equals(name)) {
            return null;
        }
        try {
            return PointPeriod.valueOf(name);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "period must be day, week, month or all");
        }
    }
}
