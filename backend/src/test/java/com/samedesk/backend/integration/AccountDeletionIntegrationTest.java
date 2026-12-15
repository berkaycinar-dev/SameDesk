package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Account deletion end to end (report item 41): rooms, personal rows, anonymized user row, tokens. */
@EnabledIfDockerAvailable
class AccountDeletionIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void deletingAnAccountLeavesRoomsErasesPersonalDataAndKeepsOtherPeoplesHistory() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account owner = api.register();
        AccountApi.Account leaving = api.register();
        AccountApi.Account visitor = api.register();

        // An invite room of someone else, joined and entered by the person who leaves.
        MockHttpServletResponse invite = api.send(post("/api/v1/rooms"), owner.accessToken(),
                "{\"name\":\"Kütüphane\",\"visibility\":\"PRIVATE\",\"maxMembers\":4}");
        String inviteRoom = AccountApi.field(invite, "id");
        assertThat(api.send(post("/api/v1/rooms/join-by-code"), leaving.accessToken(),
                "{\"inviteCode\":\"" + AccountApi.field(invite, "inviteCode") + "\"}").getStatus()).isEqualTo(200);
        assertThat(api.send(post("/api/v1/rooms/" + inviteRoom + "/sessions"), leaving.accessToken(), null).getStatus())
                .isEqualTo(200);
        // A public room of the person who leaves, with someone else inside.
        String ownRoom = AccountApi.field(api.send(post("/api/v1/rooms"), leaving.accessToken(), "{\"name\":\"Benim\"}"), "id");
        assertThat(api.send(post("/api/v1/rooms/" + ownRoom + "/sessions"), visitor.accessToken(), null).getStatus())
                .isEqualTo(200);
        jdbc.update("insert into point_events (user_id, kind, source_key, points, base_points, bonus_points, "
                + "focus_seconds, preset, earned_at) values (?::uuid, 'FOCUS_BLOCK', 'timer:1', 25, 25, 0, 1500, '25-5', now())",
                leaving.id());
        jdbc.update("insert into point_totals (user_id, points, blocks, focus_seconds, updated_at) "
                + "values (?::uuid, 25, 1, 1500, now())", leaving.id());
        jdbc.update("insert into point_period_totals (period, period_start, user_id, points, blocks, focus_seconds, "
                + "updated_at) values ('WEEK', current_date, ?::uuid, 25, 1, 1500, now())", leaving.id());

        MockHttpServletResponse wrong = api.send(post("/api/v1/users/me/delete"), leaving.accessToken(),
                "{\"password\":\"not-the-password\"}");
        assertThat(wrong.getStatus()).isEqualTo(409);
        assertThat(wrong.getContentAsString()).contains("WRONG_PASSWORD");

        assertThat(api.send(post("/api/v1/users/me/delete"), leaving.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(204);

        // Signed out everywhere, and the e-mail and name no longer lead to the account.
        assertThat(api.send(get("/api/v1/auth/me"), leaving.accessToken(), null).getStatus()).isEqualTo(401);
        assertThat(api.send(post("/api/v1/auth/refresh"), null, "{\"refreshToken\":\"" + leaving.refreshToken() + "\"}")
                .getStatus()).isEqualTo(401);
        assertThat(api.send(post("/api/v1/auth/login"), null, "{\"email\":\"" + leaving.email() + "\",\"password\":\""
                + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(401);
        assertThat(jdbc.queryForObject("select count(*) from users where id = ?::uuid and deleted_at is not null "
                + "and email like 'deleted-%@deleted.invalid' and username like 'silinmis_%' and avatar is null",
                Long.class, leaving.id())).isOne();

        // Personal rows are gone, room history stays.
        for (String table : new String[] {"point_events", "point_totals", "point_period_totals", "refresh_tokens",
                "auth_sessions", "account_tokens", "room_members"}) {
            assertThat(jdbc.queryForObject("select count(*) from " + table + " where user_id = ?::uuid", Long.class,
                    leaving.id())).as(table).isZero();
        }
        assertThat(jdbc.queryForObject("select count(*) from room_sessions where user_id = ?::uuid and ended_at is not null",
                Long.class, leaving.id())).isOne();
        // The invite room of someone else lives on; the own room is deleted, the visitor's visit closed and kept.
        assertThat(api.send(get("/api/v1/rooms/" + inviteRoom), owner.accessToken(), null).getStatus()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select count(*) from rooms where id = ?::uuid and deleted_at is not null",
                Long.class, ownRoom)).isOne();
        assertThat(jdbc.queryForObject("select count(*) from room_sessions where room_id = ?::uuid and user_id = ?::uuid "
                + "and end_reason = 'LEFT_ROOM'", Long.class, ownRoom, visitor.id())).isOne();

        // The address is free again.
        assertThat(api.send(post("/api/v1/auth/register"), null, "{\"email\":\"" + leaving.email()
                + "\",\"username\":\"" + leaving.username() + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}")
                .getStatus()).isEqualTo(201);
    }
}
