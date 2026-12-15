package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** V22 adds the room_id indexes: they must exist and be valid after the migration. */
@EnabledIfDockerAvailable
class IndexMigrationIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void roomIdIndexesExistAndAreValid() {
        List<String> valid = jdbc.queryForList("""
                select c.relname from pg_index i join pg_class c on c.oid = i.indexrelid
                where i.indisvalid and c.relname in
                  ('room_sessions_room_user_started_idx', 'github_commit_credits_room_idx', 'focus_spans_room_idx')
                """, String.class);

        assertThat(valid).containsExactlyInAnyOrder("room_sessions_room_user_started_idx",
                "github_commit_credits_room_idx", "focus_spans_room_idx");
    }
}
