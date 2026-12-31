package com.samedesk.backend.account;

import com.samedesk.backend.common.error.UnauthorizedException;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * "Download my data" (report item 42, KVKK right of access): everything kept about the signed-in person, as one JSON
 * document. Secrets are left out: password hash, refresh and e-mail link token hashes, the encrypted GitHub token.
 * Read in one read-only transaction (a consistent snapshot); no table is large per person, so it is built at once.
 * Deleted rooms the person owned or visited are included (their own history).
 */
@Service
public class AccountExportService {

    /** Raise when the shape changes, so a reader knows which fields to expect. */
    static final int FORMAT_VERSION = 1;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final JdbcTemplate jdbc;
    private final Clock clock;

    public AccountExportService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> export(UUID userId) {
        List<Map<String, Object>> profile = rows("""
                select id, email, username, display_name, working_on, created_at, email_verified_at, avatar, google_email
                from users where id = ? and deleted_at is null""", userId);
        if (profile.isEmpty()) {
            throw new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists.");
        }
        Map<String, Object> me = profile.getFirst();
        Object avatar = me.get("avatar");
        me.put("avatar", avatar == null ? null : JSON.readTree(avatar.toString()));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("formatVersion", FORMAT_VERSION);
        out.put("exportedAt", clock.instant());
        out.put("profile", me);
        out.put("roomsOwned", rows("""
                select id, name, description, theme, visibility, max_members, race_enabled, commit_bonus_enabled,
                       created_at, deleted_at
                from rooms where owner_id = ? order by created_at""", userId));
        out.put("memberships", rows("""
                select m.room_id, r.name as room_name, m.role, m.joined_at
                from room_members m join rooms r on r.id = m.room_id
                where m.user_id = ? order by m.joined_at""", userId));
        out.put("roomVisits", rows("""
                select s.room_id, r.name as room_name, s.started_at, s.last_seen_at, s.ended_at, s.end_reason
                from room_sessions s join rooms r on r.id = s.room_id
                where s.user_id = ? order by s.started_at""", userId));
        out.put("focusSpans", rows("""
                select room_id, started_at, ended_at from focus_spans where user_id = ? order by started_at""", userId));
        out.put("soloFocus", rows("""
                select started_at, ended_at, mode from solo_focus where user_id = ? order by started_at""", userId));
        out.put("points", rows("""
                select kind, points, base_points, bonus_points, focus_seconds, preset, earned_at
                from point_events where user_id = ? order by earned_at""", userId));
        out.put("raceScores", rows("""
                select room_id, period_start, focus_seconds, stopwatch_seconds, pomodoros, pomodoro_points, commits,
                       commit_points, updated_at
                from room_race_scores where user_id = ? order by period_start, room_id""", userId));
        out.put("timer", rows("""
                select mode, preset, phase, status, ends_at, remaining_seconds, started_at, elapsed_seconds,
                       completed_focus_blocks, updated_at
                from timer_states where user_id = ?""", userId).stream().findFirst().orElse(null));
        out.put("github", rows("""
                select github_user_id, login, linked_at from github_links where user_id = ?""", userId)
                .stream().findFirst().orElse(null));
        out.put("commitCredits", rows("""
                select sha, room_id, repository, points, pushed_at
                from github_commit_credits where user_id = ? order by pushed_at""", userId));
        out.put("preferences", rows("""
                select data::text as data, updated_at from user_preferences where user_id = ?""", userId)
                .stream().findFirst().map(row -> {
                    row.put("data", JSON.readTree(row.remove("data").toString()));
                    return row;
                }).orElse(null));
        out.put("feedback", rows("""
                select category, page, message, created_at from feedback where user_id = ? order by created_at""", userId));
        out.put("blockedUsers", rows("""
                select b.blocked_id, u.username, b.created_at from user_blocks b join users u on u.id = b.blocked_id
                where b.blocker_id = ? order by b.created_at""", userId));
        // Only the reports the person sent. That others blocked or reported them is not told (it would point at who did).
        out.put("reportsSent", rows("""
                select r.reported_id, u.username as reported_username, r.room_id, r.reason, r.note, r.created_at,
                       r.resolved_at
                from user_reports r join users u on u.id = r.reported_id
                where r.reporter_id = ? order by r.created_at""", userId));
        out.put("profileSettings", rows("""
                select bio, accent, featured_badges::text as featured_badges, block_order::text as block_order,
                       hidden_blocks::text as hidden_blocks, visibility, updated_at
                from user_profiles where user_id = ?""", userId).stream().findFirst().map(row -> {
                    for (String key : List.of("featuredBadges", "blockOrder", "hiddenBlocks")) {
                        row.put(key, JSON.readTree(row.get(key).toString()));
                    }
                    return row;
                }).orElse(null));
        out.put("focusDays", rows("""
                select day, focus_seconds from focus_days where user_id = ? order by day""", userId));
        out.put("badges", rows("""
                select badge, tier, earned_at from user_badges where user_id = ? order by badge""", userId));
        out.put("goals", rows("""
                select daily_minutes, weekly_minutes, updated_at from user_goals where user_id = ?""", userId)
                .stream().findFirst().orElse(null));
        out.put("signupSource", rows("""
                select utm_source, utm_medium, utm_campaign, referrer_host, created_at
                from signup_sources where user_id = ?""", userId).stream().findFirst().orElse(null));
        out.put("devices", rows("""
                select device, created_at, last_used_at, expires_at, revoked_at
                from auth_sessions where user_id = ? order by created_at""", userId));
        // Only for a member of the admin panel: nobody else's file says there is one.
        rows("select role, granted_at, paired_at from admin_members where user_id = ?", userId).stream().findFirst()
                .ifPresent(row -> out.put("adminPanel", row));
        return out;
    }

    /** The rows with camelCase keys, times as Instant and dates as LocalDate (JSON: ISO-8601). */
    private List<Map<String, Object>> rows(String sql, UUID userId) {
        return jdbc.queryForList(sql, userId).stream().map(AccountExportService::clean).collect(Collectors.toList());
    }

    private static Map<String, Object> clean(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((column, value) -> out.put(camel(column), switch (value) {
            case Timestamp t -> t.toInstant();
            case java.sql.Date d -> d.toLocalDate();
            case null -> null;
            default -> value;
        }));
        return out;
    }

    static String camel(String column) {
        StringBuilder sb = new StringBuilder();
        boolean upper = false;
        for (char c : column.toCharArray()) {
            if (c == '_') {
                upper = true;
            } else {
                sb.append(upper ? Character.toUpperCase(c) : c);
                upper = false;
            }
        }
        return sb.toString();
    }
}
