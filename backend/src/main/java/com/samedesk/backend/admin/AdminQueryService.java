package com.samedesk.backend.admin;

import com.samedesk.backend.admin.AdminViews.AuditRow;
import com.samedesk.backend.admin.AdminViews.FeedbackRow;
import com.samedesk.backend.admin.AdminViews.Funnel;
import com.samedesk.backend.admin.AdminViews.ReportRow;
import com.samedesk.backend.admin.AdminViews.ReportsResponse;
import com.samedesk.backend.admin.AdminViews.Source;
import com.samedesk.backend.admin.AdminViews.Step;
import com.samedesk.backend.admin.AdminViews.UserDetail;
import com.samedesk.backend.admin.AdminViews.UserRow;
import com.samedesk.backend.admin.AdminViews.UsersResponse;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Predicate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Reads for the panel. Days are the site's calendar days (app.points.day-zone). */
@Service
@Transactional(readOnly = true)
class AdminQueryService {

    /** Rows of the list; the counts always cover the whole period. */
    private static final int MAX_USERS = 2000;
    private static final int MAX_REPORTS = 200;
    private static final int MAX_FEEDBACK = 100;
    private static final int MAX_AUDIT = 200;

    private static final String USER_COLUMNS = """
            select u.id, u.username, u.display_name, u.created_at, u.email_verified_at, u.suspended_at,
                   (select min(s.started_at) from room_sessions s where s.user_id = u.id) as first_room_at,
                   (select min(p.earned_at) from point_events p where p.user_id = u.id) as first_block_at
            """;

    private final JdbcTemplate jdbc;
    private final AdminProperties props;
    private final Clock clock;
    private final ZoneId zone;

    AdminQueryService(JdbcTemplate jdbc, AdminProperties props, Clock clock,
                      @Value("${app.points.day-zone:Europe/Istanbul}") String zone) {
        this.jdbc = jdbc;
        this.props = props;
        this.clock = clock;
        this.zone = ZoneId.of(zone);
    }

    /** Accounts registered on or after the day, newest first. */
    public UsersResponse users(LocalDate from) {
        Timestamp start = Timestamp.from(from.atStartOfDay(zone).toInstant());
        LocalDate today = today();
        boolean sources = sourceCollected();
        Map<UUID, Source> sourceOf = sources ? sources("where s.user_id in (select id from users where created_at >= ?)",
                start) : Map.of();
        Map<UUID, List<LocalDate>> days = activeDays("select id from users where created_at >= ?", start);
        List<UserRow> all = jdbc.query(USER_COLUMNS
                + " from users u where u.created_at >= ? and u.deleted_at is null order by u.created_at desc",
                (rs, n) -> row(rs, today, days, sourceOf), start);
        return new UsersResponse(from, today, props.launchDay(), sources, funnel(all), all.size() > MAX_USERS,
                all.size() > MAX_USERS ? all.subList(0, MAX_USERS) : all);
    }

    public UserDetail user(UUID id) {
        LocalDate today = today();
        boolean sources = sourceCollected();
        Map<UUID, Source> sourceOf = sources ? sources("where s.user_id = ?", id) : Map.of();
        Map<UUID, List<LocalDate>> days = activeDays("select ?::uuid", id);
        UserRow user = jdbc.query(USER_COLUMNS + " from users u where u.id = ? and u.deleted_at is null",
                (rs, n) -> row(rs, today, days, sourceOf), id)
                .stream().findFirst().orElseThrow(AdminActionService::noUser);
        return jdbc.queryForObject("""
                select u.email, u.working_on,
                       (select r.name from room_sessions s join rooms r on r.id = s.room_id where s.user_id = u.id
                        order by s.started_at limit 1) as first_room,
                       greatest((select max(last_used_at) from auth_sessions where user_id = u.id),
                                (select max(last_seen_at) from room_sessions where user_id = u.id),
                                (select max(ended_at) from solo_focus where user_id = u.id)) as last_seen_at,
                       (select device from auth_sessions where user_id = u.id order by last_used_at desc limit 1) as device,
                       exists (select 1 from github_links where user_id = u.id) as github,
                       (select coalesce(sum(focus_seconds), 0) / 60 from focus_days where user_id = u.id) as focus_minutes,
                       (select count(*) from point_events where user_id = u.id) as blocks,
                       (select count(*) from user_reports where reported_id = u.id) as reports,
                       (select count(*) from user_reports where reported_id = u.id and resolved_at is null) as open_reports,
                       (select count(*) from user_blocks where blocked_id = u.id) as blocked_by,
                       (select count(*) from room_sessions where user_id = u.id and end_reason = 'KICKED') as kicked,
                       (select count(*) from room_bans where user_id = u.id) as room_bans,
                       exists (select 1 from admin_members where user_id = u.id) as panel_member
                from users u where u.id = ?""",
                (rs, n) -> new UserDetail(user, today, sources, maskEmail(rs.getString("email")),
                        rs.getString("first_room"), instant(rs, "last_seen_at"), rs.getString("device"),
                        rs.getBoolean("github"), rs.getString("working_on"), rs.getLong("focus_minutes"),
                        rs.getInt("blocks"), rs.getInt("reports"), rs.getInt("open_reports"), rs.getInt("blocked_by"),
                        rs.getInt("kicked"), rs.getInt("room_bans"), rs.getBoolean("panel_member")), id);
    }

    /** Open: the oldest first (it waits the longest). Closed: the last closed first. */
    public ReportsResponse reports(boolean open) {
        List<ReportRow> rows = jdbc.query("""
                select r.id, r.reason, r.note, room.name as room, r.created_at, r.reported_id, u.username,
                       u.display_name, u.suspended_at is not null as suspended, r.reported_name, r.reported_working_on,
                       r.resolved_at, r.outcome, closer.username as closed_by
                from user_reports r join users u on u.id = r.reported_id
                left join rooms room on room.id = r.room_id
                left join users closer on closer.id = r.resolved_by
                """ + (open ? "where r.resolved_at is null order by r.created_at"
                        : "where r.resolved_at is not null order by r.resolved_at desc") + " limit " + MAX_REPORTS,
                (rs, n) -> new ReportRow(rs.getObject("id", UUID.class), rs.getString("reason"), rs.getString("note"),
                        rs.getString("room"), instant(rs, "created_at"), rs.getObject("reported_id", UUID.class),
                        rs.getString("username"), rs.getString("display_name"), rs.getBoolean("suspended"),
                        rs.getString("reported_name"), rs.getString("reported_working_on"), instant(rs, "resolved_at"),
                        rs.getString("outcome"), rs.getString("closed_by")));
        return jdbc.queryForObject("""
                select count(*) filter (where resolved_at is null), count(*) filter (where resolved_at is not null)
                from user_reports""", (rs, n) -> new ReportsResponse(rs.getInt(1), rs.getInt(2), rows));
    }

    public List<FeedbackRow> feedback() {
        return jdbc.query("""
                select f.id, f.category, f.page, f.message, f.created_at, f.user_id, u.username, u.display_name
                from feedback f join users u on u.id = f.user_id order by f.created_at desc limit\s""" + MAX_FEEDBACK,
                (rs, n) -> new FeedbackRow(rs.getObject("id", UUID.class), rs.getString("category"),
                        rs.getString("page"), rs.getString("message"), instant(rs, "created_at"),
                        rs.getObject("user_id", UUID.class), rs.getString("username"), rs.getString("display_name")));
    }

    /** Names are read now, not from the log: a deleted account shows its anonymous name. */
    public List<AuditRow> audit() {
        return jdbc.query("""
                select a.id, a.at, actor.username as actor, a.action, a.target_id, target.username as target, a.detail
                from admin_audit a left join users actor on actor.id = a.actor_id
                left join users target on target.id = a.target_id
                order by a.id desc limit\s""" + MAX_AUDIT,
                (rs, n) -> new AuditRow(rs.getLong("id"), instant(rs, "at"), rs.getString("actor"),
                        rs.getString("action"), rs.getObject("target_id", UUID.class), rs.getString("target"),
                        rs.getString("detail")));
    }

    LocalDate today() {
        return clock.instant().atZone(zone).toLocalDate();
    }

    LocalDate launchDay() {
        return props.launchDay();
    }

    static String maskEmail(String email) {
        int at = email.lastIndexOf('@');
        return email.substring(0, Math.min(2, Math.max(1, at - 1))) + "•••" + email.substring(at);
    }

    private UserRow row(ResultSet rs, LocalDate today, Map<UUID, List<LocalDate>> days, Map<UUID, Source> sources)
            throws SQLException {
        UUID id = rs.getObject("id", UUID.class);
        Instant created = instant(rs, "created_at");
        Instant verified = instant(rs, "email_verified_at");
        Instant room = instant(rs, "first_room_at");
        Instant block = instant(rs, "first_block_at");
        LocalDate day = created.atZone(zone).toLocalDate();
        List<LocalDate> active = days.getOrDefault(id, List.of()).stream().filter(d -> !d.isBefore(day)).toList();
        LocalDate returned = active.stream().filter(d -> d.isAfter(day)).findFirst().orElse(null);
        Step step = verified == null ? Step.VERIFY : room == null ? Step.ROOM : block == null ? Step.BLOCK
                : returned == null ? Step.RETURN : Step.DONE;
        return new UserRow(id, rs.getString("username"), rs.getString("display_name"), created,
                // Google vouches for the address at the sign-up itself (User.fromGoogle); a mailed link takes longer.
                created.equals(verified), verified, room, block, returned, step, day.equals(today) && step != Step.DONE,
                rs.getTimestamp("suspended_at") != null, active, sources.get(id));
    }

    static Funnel funnel(List<UserRow> users) {
        // Whoever registered today is always waiting: nobody can have come back on another day yet.
        List<UserRow> older = users.stream().filter(u -> !u.waiting()).toList();
        int returned = count(older, u -> u.returnedOn() != null);
        int notReturned = count(older, u -> u.step() == Step.RETURN);
        return new Funnel(users.size(), count(users, u -> u.verifiedAt() != null),
                count(users, u -> u.firstRoomAt() != null), count(users, u -> u.firstBlockAt() != null), returned,
                older.size(), stopped(users, Step.VERIFY), stopped(users, Step.ROOM), stopped(users, Step.BLOCK),
                notReturned, older.size() - returned - notReturned);
    }

    private static int stopped(List<UserRow> users, Step step) {
        return count(users, u -> u.step() == step && !u.waiting());
    }

    private static int count(List<UserRow> users, Predicate<UserRow> which) {
        return (int) users.stream().filter(which).count();
    }

    /** Days each person was in a room or in focus, in order. */
    private Map<UUID, List<LocalDate>> activeDays(String ids, Object arg) {
        Map<UUID, List<LocalDate>> out = new HashMap<>();
        jdbc.query("""
                with who as materialized (%s)
                select user_id, (started_at at time zone '%2$s')::date as day from room_sessions
                where user_id in (select * from who)
                union select user_id, (last_seen_at at time zone '%2$s')::date from room_sessions
                where user_id in (select * from who)
                union select user_id, day from focus_days where focus_seconds > 0 and user_id in (select * from who)
                union select user_id, (ended_at at time zone '%2$s')::date from solo_focus
                where user_id in (select * from who)
                order by day""".formatted(ids, zone.getId()), rs -> {
                    out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new java.util.ArrayList<>())
                            .add(rs.getObject(2, LocalDate.class));
                }, arg);
        return out;
    }

    /**
     * Where people come from is collected by a change of its own (V39, signup_sources) that can be live before or after
     * the panel; until then the panel says it is not collected.
     */
    private boolean sourceCollected() {
        return Boolean.TRUE.equals(jdbc.queryForObject("select to_regclass('signup_sources') is not null", Boolean.class));
    }

    private Map<UUID, Source> sources(String where, Object arg) {
        Map<UUID, Source> out = new HashMap<>();
        jdbc.query("select s.user_id, s.utm_source, s.utm_medium, s.utm_campaign, s.referrer_host from signup_sources s "
                + where, rs -> {
                    out.put(rs.getObject(1, UUID.class),
                            new Source(rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5)));
                }, arg);
        return out;
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }
}
