package com.samedesk.backend.stats;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Focus history and badges from what the server counted (Y9): focus seconds per day (focus_days, room visits) and
 * credited pomodoros per day (point_period_totals DAY) and in all (point_totals). Nothing comes from the browser.
 */
@Service
public class FocusStatsService {

    /** Default range: 26 weeks, the profile calendar. */
    public static final int DEFAULT_DAYS = 182;
    /** Longest range one request may ask for. */
    public static final int MAX_DAYS = 400;

    /** Badge ids and tier thresholds (the site's, profileStats.js). */
    static final Map<String, List<Integer>> STEPS = Map.of(
            "streak", List.of(3, 7, 30, 100),
            "hours", List.of(10, 50, 200, 1000),
            "pomodoro", List.of(10, 100, 500, 2000),
            "goals", List.of(5, 25, 100, 365),
            "github", List.of(1));
    static final List<String> BADGE_ORDER = List.of("streak", "hours", "pomodoro", "goals", "github");

    private final JdbcTemplate jdbc;
    private final FocusDays focusDays;
    private final GoalService goals;
    private final Clock clock;

    public FocusStatsService(JdbcTemplate jdbc, FocusDays focusDays, GoalService goals, Clock clock) {
        this.jdbc = jdbc;
        this.focusDays = focusDays;
        this.goals = goals;
        this.clock = clock;
    }

    public LocalDate today() {
        return clock.instant().atZone(focusDays.zone()).toLocalDate();
    }

    /** The default range: the last 182 days up to today. */
    @Transactional(readOnly = true)
    public StatsResponse stats(UUID userId) {
        LocalDate today = today();
        return stats(userId, today.minusDays(DEFAULT_DAYS - 1), today);
    }

    /**
     * Days, totals and streaks. A missing bound is taken from the other one (182 days); from after to or a range of
     * more than 400 days is 400.
     */
    @Transactional(readOnly = true)
    public StatsResponse stats(UUID userId, LocalDate from, LocalDate to) {
        LocalDate today = today();
        LocalDate end = to != null ? to : from != null ? from.plusDays(DEFAULT_DAYS - 1) : today;
        LocalDate start = from != null ? from : end.minusDays(DEFAULT_DAYS - 1);
        if (start.isAfter(end) || ChronoUnit.DAYS.between(start, end) >= MAX_DAYS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "from must not be after to, and the range may be at most " + MAX_DAYS + " days");
        }
        TreeMap<LocalDate, long[]> byDay = new TreeMap<>();
        jdbc.query("select day, focus_seconds from focus_days where user_id = ? and day between ? and ?",
                rs -> {
                    byDay.computeIfAbsent(rs.getDate(1).toLocalDate(), d -> new long[2])[0] = rs.getLong(2);
                }, userId, Date.valueOf(start), Date.valueOf(end));
        jdbc.query("""
                select period_start, blocks from point_period_totals
                where period = 'DAY' and user_id = ? and period_start between ? and ?""",
                rs -> {
                    byDay.computeIfAbsent(rs.getDate(1).toLocalDate(), d -> new long[2])[1] = rs.getLong(2);
                }, userId, Date.valueOf(start), Date.valueOf(end));

        List<StatsDay> days = new ArrayList<>();
        long focus = 0;
        int pomodoros = 0;
        int active = 0;
        StatsDay best = null;
        for (Map.Entry<LocalDate, long[]> e : byDay.entrySet()) {
            StatsDay d = new StatsDay(e.getKey(), e.getValue()[0], (int) e.getValue()[1]);
            if (d.focusSeconds() == 0 && d.pomodoros() == 0) {
                continue;
            }
            days.add(d);
            focus += d.focusSeconds();
            pomodoros += d.pomodoros();
            if (d.focusSeconds() > 0) {
                active++;
            }
            if (best == null || d.focusSeconds() > best.focusSeconds()) {
                best = d;
            }
        }
        List<LocalDate> activeDays = activeDays(userId);
        return new StatsResponse(start, end, today, focusDays.zone().getId(), days, focus, pomodoros, active,
                best != null && best.focusSeconds() > 0 ? best : null, currentStreak(activeDays, today),
                longestStreak(activeDays), allTimeFocusSeconds(userId), allTimePomodoros(userId));
    }

    /**
     * The badges, computed now and never lower than a tier reached before (user_badges): a raised tier is stored
     * with its time. Writes, so call it in a read-write transaction.
     */
    @Transactional
    public List<BadgeResponse> badges(UUID userId) {
        List<LocalDate> activeDays = activeDays(userId);
        int dailyGoal = goals.dailyMinutes(userId);
        Long goalDays = jdbc.queryForObject("select count(*) from focus_days where user_id = ? and focus_seconds >= ?",
                Long.class, userId, dailyGoal * 60);
        Boolean github = jdbc.queryForObject("select exists (select 1 from github_links where user_id = ?)",
                Boolean.class, userId);
        Map<String, Long> have = Map.of(
                "streak", (long) longestStreak(activeDays),
                "hours", allTimeFocusSeconds(userId) / 3600,
                "pomodoro", allTimePomodoros(userId),
                "goals", goalDays == null ? 0 : goalDays,
                "github", Boolean.TRUE.equals(github) ? 1L : 0L);

        record Stored(int tier, Instant at) { }
        Map<String, Stored> stored = new HashMap<>();
        jdbc.query("select badge, tier, earned_at from user_badges where user_id = ?", rs -> {
            stored.put(rs.getString(1), new Stored(rs.getInt(2), rs.getTimestamp(3).toInstant()));
        }, userId);

        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        List<BadgeResponse> out = new ArrayList<>();
        for (String id : BADGE_ORDER) {
            List<Integer> steps = STEPS.get(id);
            long count = have.get(id);
            int computed = tierOf(steps, count);
            Stored before = stored.get(id);
            int tier = Math.max(computed, before == null ? -1 : before.tier());
            Instant earnedAt = before == null ? null : before.at();
            if (computed >= 0 && (before == null || computed > before.tier())) {
                jdbc.update("""
                        insert into user_badges (user_id, badge, tier, earned_at) values (?, ?, ?, ?)
                        on conflict (user_id, badge) do update set tier = excluded.tier, earned_at = excluded.earned_at
                        where user_badges.tier < excluded.tier""",
                        userId, id, computed, Timestamp.from(now));
                earnedAt = now;
            }
            Integer next = tier + 1 < steps.size() ? steps.get(tier + 1) : null;
            out.add(new BadgeResponse(id, count, steps, tier, next, tier >= 0 ? earnedAt : null));
        }
        return out;
    }

    /** Highest tier whose threshold the count reaches; -1 = none. */
    static int tierOf(List<Integer> steps, long count) {
        int tier = -1;
        for (int i = 0; i < steps.size(); i++) {
            if (count >= steps.get(i)) {
                tier = i;
            }
        }
        return tier;
    }

    /** Consecutive days with focus up to today, or up to yesterday while today has none yet. */
    static int currentStreak(List<LocalDate> activeDays, LocalDate today) {
        java.util.Set<LocalDate> set = new java.util.HashSet<>(activeDays);
        LocalDate day = set.contains(today) ? today : today.minusDays(1);
        int n = 0;
        while (set.contains(day)) {
            n++;
            day = day.minusDays(1);
        }
        return n;
    }

    /** Longest run of consecutive days; activeDays sorted oldest first. */
    static int longestStreak(List<LocalDate> activeDays) {
        int best = 0;
        int run = 0;
        LocalDate prev = null;
        for (LocalDate d : activeDays) {
            run = prev != null && prev.plusDays(1).equals(d) ? run + 1 : 1;
            best = Math.max(best, run);
            prev = d;
        }
        return best;
    }

    private List<LocalDate> activeDays(UUID userId) {
        return jdbc.query("select day from focus_days where user_id = ? and focus_seconds > 0 order by day",
                (rs, n) -> rs.getDate(1).toLocalDate(), userId);
    }

    private long allTimeFocusSeconds(UUID userId) {
        Long s = jdbc.queryForObject("select coalesce(sum(focus_seconds), 0) from focus_days where user_id = ?",
                Long.class, userId);
        return s == null ? 0 : s;
    }

    private long allTimePomodoros(UUID userId) {
        return jdbc.query("select blocks from point_totals where user_id = ?", (rs, n) -> rs.getLong(1), userId)
                .stream().findFirst().orElse(0L);
    }
}
