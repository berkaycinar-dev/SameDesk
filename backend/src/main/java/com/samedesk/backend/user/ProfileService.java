package com.samedesk.backend.user;

import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.stats.BadgeResponse;
import com.samedesk.backend.stats.FocusStatsService;
import com.samedesk.backend.stats.StatsResponse;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * The profile on the server (Y8): display name and working-on line (on users, the room lists show them) and the
 * profile page settings (user_profiles, V29). Others read it through {@link #view}, which applies the visibility:
 * EVERYONE anyone signed in, ROOMMATES only people who share a room with the owner, ONLY_ME nobody else.
 */
@Service
public class ProfileService {

    static final String USER_NOT_FOUND = "USER_NOT_FOUND";
    static final String PROFILE_HIDDEN = "PROFILE_HIDDEN";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<List<String>> IDS = new TypeReference<>() { };

    /** The saved page settings, or the defaults (updatedAt null) when nothing was saved. */
    record Settings(String bio, String accent, List<String> featured, List<String> order, List<String> hidden,
                    ProfileVisibility visibility, Instant updatedAt) {
        static final Settings DEFAULT = new Settings("", ProfileRules.DEFAULT_ACCENT, List.of(), ProfileRules.BLOCKS,
                List.of(), ProfileVisibility.EVERYONE, null);
    }

    private final UserRepository users;
    private final FocusStatsService stats;
    private final UserBlockService blocks;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public ProfileService(UserRepository users, FocusStatsService stats, UserBlockService blocks, JdbcTemplate jdbc,
                          Clock clock) {
        this.users = users;
        this.stats = stats;
        this.blocks = blocks;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** Read-write: computing the badges stores a newly reached tier. */
    @Transactional
    public ProfileResponse mine(UUID userId) {
        return response(load(userId), settings(userId));
    }

    /** Changes the fields that are not null (see {@link UpdateProfileRequest}); the rest stays. */
    @Transactional
    public ProfileResponse update(UUID userId, UpdateProfileRequest r) {
        User user = load(userId);
        Settings old = settings(userId);
        String displayName = r.displayName() == null ? user.getDisplayName() : ProfileRules.displayName(r.displayName());
        String workingOn = r.workingOn() == null ? user.getWorkingOn() : ProfileRules.workingOn(r.workingOn());
        Settings next = new Settings(
                r.bio() == null ? old.bio() : ProfileRules.bio(r.bio()),
                r.accent() == null ? old.accent() : ProfileRules.accent(r.accent()),
                r.featuredBadges() == null ? old.featured() : ProfileRules.featured(r.featuredBadges()),
                r.blockOrder() == null ? old.order() : ProfileRules.blockOrder(r.blockOrder()),
                r.hiddenBlocks() == null ? old.hidden() : ProfileRules.hiddenBlocks(r.hiddenBlocks()),
                r.visibility() == null ? old.visibility() : r.visibility(),
                clock.instant().truncatedTo(ChronoUnit.MICROS)); // what the database keeps
        user.changeProfileLine(displayName, workingOn);
        jdbc.update("""
                insert into user_profiles
                    (user_id, bio, accent, featured_badges, block_order, hidden_blocks, visibility, updated_at)
                values (?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?)
                on conflict (user_id) do update set bio = excluded.bio, accent = excluded.accent,
                    featured_badges = excluded.featured_badges, block_order = excluded.block_order,
                    hidden_blocks = excluded.hidden_blocks, visibility = excluded.visibility,
                    updated_at = excluded.updated_at""",
                userId, next.bio(), next.accent(), JSON.writeValueAsString(next.featured()),
                JSON.writeValueAsString(next.order()), JSON.writeValueAsString(next.hidden()), next.visibility().name(),
                Timestamp.from(next.updatedAt()));
        return response(user, next);
    }

    /**
     * Someone's profile for the signed-in viewer. 404 USER_NOT_FOUND when there is no such (undeleted) account,
     * 404 PROFILE_HIDDEN when its visibility does not let the viewer in (same status: the room endpoints also
     * answer 404 for what the caller may not see; the code lets the site say why). A block between the two, whichever
     * way round, gives the same PROFILE_HIDDEN, so the blocked person cannot tell it from a private profile.
     */
    @Transactional
    public PublicProfileResponse view(UUID viewerId, String username) {
        UUID ownerId = jdbc.query("select id from users where lower(username) = lower(?) and deleted_at is null",
                (rs, n) -> rs.getObject(1, UUID.class), username).stream().findFirst()
                .orElseThrow(() -> new NotFoundException(USER_NOT_FOUND, "No user with this name."));
        User owner = load(ownerId);
        Settings s = settings(ownerId);
        boolean mine = ownerId.equals(viewerId);
        if (!mine && (blocks.eitherBlocked(viewerId, ownerId) || !allowed(s.visibility(), viewerId, ownerId))) {
            throw new NotFoundException(PROFILE_HIDDEN, "This profile is not shown to you.");
        }
        List<BadgeResponse> all = stats.badges(ownerId);
        List<String> earned = s.featured().stream()
                .filter(id -> all.stream().anyMatch(b -> b.id().equals(id) && b.tier() >= 0)).toList();
        // Hidden blocks are left out here, not only on the site (rapor 2, 1.4). A hidden badge block still shows the
        // featured badges: the owner chose those for under the name.
        List<BadgeResponse> badges = mine || !s.hidden().contains("badges") ? all
                : all.stream().filter(b -> earned.contains(b.id())).toList();
        boolean hideStats = !mine && s.hidden().contains("stats");
        boolean hideCalendar = !mine && s.hidden().contains("calendar");
        StatsResponse shown = hideStats && hideCalendar ? null : stats.stats(ownerId);
        if (shown != null && hideStats) {
            shown = calendarOnly(shown);
        }
        return new PublicProfileResponse(owner.getId(), owner.getUsername(), owner.getDisplayName(), owner.getAvatar(),
                owner.getCreatedAt(), s.bio(), s.accent(), earned, s.order(), s.hidden(), owner.getWorkingOn(),
                githubLinked(ownerId), mine, badges, shown);
    }

    /** The calendar's days without the stats block's figures (totals, best day, streaks). */
    static StatsResponse calendarOnly(StatsResponse s) {
        return new StatsResponse(s.from(), s.to(), s.today(), s.zone(), s.days(), 0, 0, 0, null, 0, 0, 0, 0);
    }

    /** Whether the viewer passes the owner's visibility setting (the owner is checked by the caller). */
    boolean allowed(ProfileVisibility visibility, UUID viewerId, UUID ownerId) {
        return switch (visibility) {
            case EVERYONE -> true;
            case ONLY_ME -> false;
            case ROOMMATES -> roommates(viewerId, ownerId);
        };
    }

    /** Members of the same (not deleted) invite room, or both inside the same room now. */
    boolean roommates(UUID a, UUID b) {
        Boolean shared = jdbc.queryForObject("""
                select exists (
                    select 1 from room_members x
                    join room_members y on y.room_id = x.room_id
                    join rooms r on r.id = x.room_id and r.deleted_at is null
                    where x.user_id = ? and y.user_id = ?)
                or exists (
                    select 1 from room_sessions x
                    join room_sessions y on y.room_id = x.room_id and y.ended_at is null
                    where x.user_id = ? and x.ended_at is null and y.user_id = ?)""",
                Boolean.class, a, b, a, b);
        return Boolean.TRUE.equals(shared);
    }

    Settings settings(UUID userId) {
        return jdbc.query("""
                select bio, accent, featured_badges::text, block_order::text, hidden_blocks::text, visibility,
                       updated_at
                from user_profiles where user_id = ?""", ProfileService::settingsRow, userId)
                .stream().findFirst().orElse(Settings.DEFAULT);
    }

    private static Settings settingsRow(ResultSet rs, int n) throws SQLException {
        return new Settings(rs.getString(1), rs.getString(2), ids(rs.getString(3)), ids(rs.getString(4)),
                ids(rs.getString(5)), ProfileVisibility.valueOf(rs.getString(6)), rs.getTimestamp(7).toInstant());
    }

    private static List<String> ids(String json) {
        return List.copyOf(JSON.readValue(json, IDS));
    }

    private ProfileResponse response(User user, Settings s) {
        return new ProfileResponse(user.getId(), user.getUsername(), user.getDisplayName(), user.getAvatar(),
                user.getCreatedAt(), s.bio(), s.accent(), s.featured(), s.order(), s.hidden(), user.getWorkingOn(),
                s.visibility(), githubLinked(user.getId()), s.updatedAt(), stats.badges(user.getId()));
    }

    private boolean githubLinked(UUID userId) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "select exists (select 1 from github_links where user_id = ?)", Boolean.class, userId));
    }

    private User load(UUID userId) {
        return users.findById(userId)
                .filter(u -> u.getDeletedAt() == null)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
    }
}
