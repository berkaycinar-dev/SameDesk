package com.samedesk.backend.point;

import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * The running point totals of V23: all time ({@code point_totals}) and per day, week and month
 * ({@code point_period_totals}). Written only by {@link #add}, in the transaction that saves the point event, so a
 * total never differs from its rows. Plain SQL: the upsert and the rank queries have no JPA form.
 */
@Repository
public class PointTotalsRepository {

    /** One person's totals, all time or in one period. */
    public record Totals(long points, long blocks, long focusSeconds) {
        public static final Totals ZERO = new Totals(0, 0, 0);
    }

    /** A leaderboard row (without its rank). avatar is the stored avatar JSON or null. */
    public record Row(UUID userId, String username, String avatar, long points, long blocks, long focusSeconds) {
    }

    /** A shorter (custom) block earns its minutes but is not counted as a block: the pomodoro badges read that count. */
    static final int MIN_COUNTED_BLOCK_SECONDS = 25 * 60;

    private final JdbcTemplate jdbc;

    public PointTotalsRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Adds one award to the all-time row and to the day, week and month that contain {@code day}. Points and focus
     * time always count; {@code blocks} only grows for {@link #MIN_COUNTED_BLOCK_SECONDS} and longer.
     */
    public void add(UUID userId, int points, int focusSeconds, LocalDate day, Instant now) {
        Timestamp at = Timestamp.from(now);
        int blocks = focusSeconds >= MIN_COUNTED_BLOCK_SECONDS ? 1 : 0;
        jdbc.update("""
                insert into point_totals (user_id, points, blocks, focus_seconds, updated_at)
                values (?, ?, ?, ?, ?)
                on conflict (user_id) do update set
                    points = point_totals.points + excluded.points,
                    blocks = point_totals.blocks + excluded.blocks,
                    focus_seconds = point_totals.focus_seconds + excluded.focus_seconds,
                    updated_at = excluded.updated_at
                """, userId, points, blocks, focusSeconds, at);
        for (PointPeriod period : PointPeriod.values()) {
            jdbc.update("""
                    insert into point_period_totals
                        (period, period_start, user_id, points, blocks, focus_seconds, updated_at)
                    values (?, ?, ?, ?, ?, ?, ?)
                    on conflict (period, period_start, user_id) do update set
                        points = point_period_totals.points + excluded.points,
                        blocks = point_period_totals.blocks + excluded.blocks,
                        focus_seconds = point_period_totals.focus_seconds + excluded.focus_seconds,
                        updated_at = excluded.updated_at
                    """, period.name(), Date.valueOf(period.start(day)), userId, points, blocks,
                    focusSeconds, at);
        }
    }

    /** All-time totals; zero for someone who has earned nothing. */
    public Totals total(UUID userId) {
        return jdbc.query("select points, blocks, focus_seconds from point_totals where user_id = ?",
                PointTotalsRepository::totals, userId).stream().findFirst().orElse(Totals.ZERO);
    }

    /** Totals of one period; zero when nothing was earned in it. */
    public Totals inPeriod(UUID userId, PointPeriod period, LocalDate start) {
        return jdbc.query("""
                select points, blocks, focus_seconds from point_period_totals
                where period = ? and period_start = ? and user_id = ?
                """, PointTotalsRepository::totals, period.name(), Date.valueOf(start), userId)
                .stream().findFirst().orElse(Totals.ZERO);
    }

    // ---------- leaderboard: period null = all time ----------
    // A deleted account (users.deleted_at) never shows or counts: its totals are erased with it, and these filters
    // also cover a row written by a block that settled while the deletion ran (R2-2.6).

    private static final String LIVE_USER =
            " exists (select 1 from users u where u.id = t.user_id and u.deleted_at is null)";


    /** Best first, ties by user id. One index range of point_totals_rank_idx / point_period_totals_rank_idx. */
    public List<Row> page(PointPeriod period, LocalDate start, int offset, int limit) {
        if (period == null) {
            return jdbc.query("""
                    select t.user_id, u.username, u.avatar, t.points, t.blocks, t.focus_seconds
                    from point_totals t join users u on u.id = t.user_id
                    where u.deleted_at is null
                    order by t.points desc, t.user_id
                    limit ? offset ?
                    """, PointTotalsRepository::row, limit, offset);
        }
        return jdbc.query("""
                select t.user_id, u.username, u.avatar, t.points, t.blocks, t.focus_seconds
                from point_period_totals t join users u on u.id = t.user_id
                where t.period = ? and t.period_start = ? and u.deleted_at is null
                order by t.points desc, t.user_id
                limit ? offset ?
                """, PointTotalsRepository::row, period.name(), Date.valueOf(start), limit, offset);
    }

    /** People with any points in the period (deleted accounts left out, as in {@link #page}). */
    public long count(PointPeriod period, LocalDate start) {
        Long n = period == null
                ? jdbc.queryForObject("select count(*) from point_totals t where" + LIVE_USER, Long.class)
                : jdbc.queryForObject("select count(*) from point_period_totals t where t.period = ? and t.period_start = ?"
                        + " and" + LIVE_USER, Long.class, period.name(), Date.valueOf(start));
        return n == null ? 0 : n;
    }

    /** How many people have more than {@code points} in the period; rank = this + 1 (equal points share a rank). */
    public long countAbove(PointPeriod period, LocalDate start, long points) {
        Long n = period == null
                ? jdbc.queryForObject("select count(*) from point_totals t where t.points > ? and" + LIVE_USER,
                        Long.class, points)
                : jdbc.queryForObject("select count(*) from point_period_totals t"
                        + " where t.period = ? and t.period_start = ? and t.points > ? and" + LIVE_USER,
                        Long.class, period.name(), Date.valueOf(start), points);
        return n == null ? 0 : n;
    }

    /** One person's row in the period, empty when they have no points in it. */
    public Optional<Row> find(PointPeriod period, LocalDate start, UUID userId) {
        List<Row> rows = period == null
                ? jdbc.query("""
                        select t.user_id, u.username, u.avatar, t.points, t.blocks, t.focus_seconds
                        from point_totals t join users u on u.id = t.user_id
                        where t.user_id = ? and u.deleted_at is null
                        """, PointTotalsRepository::row, userId)
                : jdbc.query("""
                        select t.user_id, u.username, u.avatar, t.points, t.blocks, t.focus_seconds
                        from point_period_totals t join users u on u.id = t.user_id
                        where t.period = ? and t.period_start = ? and t.user_id = ? and u.deleted_at is null
                        """, PointTotalsRepository::row, period.name(), Date.valueOf(start), userId);
        return rows.stream().findFirst();
    }

    private static Totals totals(ResultSet rs, int i) throws SQLException {
        return new Totals(rs.getLong("points"), rs.getLong("blocks"), rs.getLong("focus_seconds"));
    }

    private static Row row(ResultSet rs, int i) throws SQLException {
        return new Row(rs.getObject("user_id", UUID.class), rs.getString("username"), rs.getString("avatar"),
                rs.getLong("points"), rs.getLong("blocks"), rs.getLong("focus_seconds"));
    }
}
