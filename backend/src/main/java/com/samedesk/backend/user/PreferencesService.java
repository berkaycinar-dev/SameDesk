package com.samedesk.backend.user;

import com.samedesk.backend.common.error.UnauthorizedException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** One JSON preferences document per user (Y6). PUT replaces the whole document. */
@Service
public class PreferencesService {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final JdbcTemplate jdbc;
    private final Clock clock;

    public PreferencesService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PreferencesResponse get(UUID userId) {
        List<PreferencesResponse> rows = jdbc.query("select data::text, updated_at from user_preferences where user_id = ?",
                (rs, n) -> new PreferencesResponse(JSON.readTree(rs.getString(1)),
                        rs.getTimestamp(2).toInstant()), userId);
        return rows.isEmpty() ? new PreferencesResponse(JSON.createObjectNode(), null) : rows.getFirst();
    }

    @Transactional
    public PreferencesResponse replace(UUID userId, JsonNode document) {
        String json = PreferencesRules.toJson(document);
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS); // what the database keeps
        try {
            jdbc.update("""
                    insert into user_preferences (user_id, data, updated_at) values (?, ?::jsonb, ?)
                    on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at""",
                    userId, json, Timestamp.from(now));
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            // The users row is gone (account deleted between the token check and now).
            throw new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists.");
        }
        return new PreferencesResponse(JSON.readTree(json), now);
    }
}
