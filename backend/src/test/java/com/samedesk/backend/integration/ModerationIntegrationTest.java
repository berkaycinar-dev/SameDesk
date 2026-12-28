package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.samedesk.backend.retention.RetentionService;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** V37: blocking (profiles, room and race lists) and reporting people, export, retention and account deletion. */
@EnabledIfDockerAvailable
class ModerationIntegrationTest extends PostgresIntegrationTest {

    private static final String PROFILE = "/api/v1/users/me/profile";
    private static final String BLOCKS = "/api/v1/users/me/blocks";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    RetentionService retention;

    @Test
    void blockingIsRepeatableListedAndLifted() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        String url = BLOCKS + "/" + bob.id();

        assertThat(api.send(put(url), null, null).getStatus()).isEqualTo(401);
        assertThat(api.send(put(url), ada.accessToken(), null).getStatus()).isEqualTo(204);
        assertThat(api.send(put(url), ada.accessToken(), null).getStatus()).as("again").isEqualTo(204);
        JsonNode list = body(api.send(get(BLOCKS), ada.accessToken(), null));
        assertThat(list.size()).isOne();
        assertThat(list.get(0).path("userId").asString()).isEqualTo(bob.id());
        assertThat(list.get(0).path("username").asString()).isEqualTo(bob.username());
        assertThat(list.get(0).path("blockedAt").asString()).endsWith("Z");
        assertThat(body(api.send(get(BLOCKS), bob.accessToken(), null)).size()).as("the blocked person sees nothing").isZero();

        MockHttpServletResponse self = api.send(put(BLOCKS + "/" + ada.id()), ada.accessToken(), null);
        assertThat(self.getStatus()).isEqualTo(409);
        assertThat(self.getContentAsString()).contains("CANNOT_BLOCK_SELF");
        MockHttpServletResponse nobody = api.send(put(BLOCKS + "/" + UUID.randomUUID()), ada.accessToken(), null);
        assertThat(nobody.getStatus()).isEqualTo(404);
        assertThat(nobody.getContentAsString()).contains("USER_NOT_FOUND");

        assertThat(api.send(delete(url), ada.accessToken(), null).getStatus()).isEqualTo(204);
        assertThat(api.send(delete(url), ada.accessToken(), null).getStatus()).as("again").isEqualTo(204);
        assertThat(body(api.send(get(BLOCKS), ada.accessToken(), null)).size()).isZero();
    }

    @Test
    void aBlockClosesBothProfilesAndHidesTheBlockedPersonsTextFromTheBlockerOnly() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        api.send(put(PROFILE), ada.accessToken(), "{\"displayName\":\"Ada L.\",\"workingOn\":\"tez\"}");
        api.send(put(PROFILE), bob.accessToken(), "{\"displayName\":\"Kötü Söz\",\"workingOn\":\"kötü satır\"}");
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), ada.accessToken(),
                "{\"name\":\"Masa\",\"raceEnabled\":true}"), "id");
        String sessions = "/api/v1/rooms/" + room + "/sessions";
        api.send(post(sessions), ada.accessToken(), null);
        api.send(post(sessions), bob.accessToken(), null);
        String before = row(body(api.send(get(sessions + "/active"), ada.accessToken(), null)), bob).path("seat").toString();

        api.send(put(BLOCKS + "/" + bob.id()), ada.accessToken(), null);

        JsonNode seenByAda = body(api.send(get(sessions + "/active"), ada.accessToken(), null));
        assertThat(seenByAda.size()).as("nobody leaves the room").isEqualTo(2);
        JsonNode bobRow = row(seenByAda, bob);
        assertThat(bobRow.path("displayName").isNull()).isTrue();
        assertThat(bobRow.path("workingOn").isNull()).isTrue();
        assertThat(bobRow.path("username").asString()).isEqualTo(bob.username());
        assertThat(bobRow.path("seat").toString()).isEqualTo(before);
        assertThat(row(seenByAda, ada).path("displayName").asString()).isEqualTo("Ada L.");
        JsonNode race = body(api.send(get("/api/v1/rooms/" + room + "/race"), ada.accessToken(), null)).path("entries");
        assertThat(race.size()).isEqualTo(2);
        assertThat(row(race, bob).path("displayName").isNull()).isTrue();

        // The blocked person's lists do not change, so they cannot tell.
        JsonNode seenByBob = body(api.send(get(sessions + "/active"), bob.accessToken(), null));
        assertThat(row(seenByBob, ada).path("displayName").asString()).isEqualTo("Ada L.");
        assertThat(row(seenByBob, ada).path("workingOn").asString()).isEqualTo("tez");

        assertHidden(api.send(get("/api/v1/users/" + bob.username()), ada.accessToken(), null));
        assertHidden(api.send(get("/api/v1/users/" + ada.username()), bob.accessToken(), null));
        assertThat(api.send(get("/api/v1/users/" + ada.username()), ada.accessToken(), null).getStatus()).isEqualTo(200);

        api.send(delete(BLOCKS + "/" + bob.id()), ada.accessToken(), null);
        assertThat(api.send(get("/api/v1/users/" + bob.username()), ada.accessToken(), null).getStatus()).isEqualTo(200);
        assertThat(row(body(api.send(get(sessions + "/active"), ada.accessToken(), null)), bob).path("displayName")
                .asString()).isEqualTo("Kötü Söz");
    }

    @Test
    void aReportIsStoredOnceWhileOpen() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), ada.accessToken(), "{\"name\":\"Masa\"}"), "id");
        String url = "/api/v1/users/" + bob.id() + "/reports";

        assertThat(api.send(post(url), null, "{\"reason\":\"SPAM\"}").getStatus()).isEqualTo(401);
        assertThat(api.send(post(url), ada.accessToken(), "{\"note\":\"nedensiz\"}").getStatus()).isEqualTo(400);
        assertThat(api.send(post(url), ada.accessToken(), "{\"reason\":\"RUDE\"}").getStatus()).isEqualTo(400);
        assertThat(api.send(post(url), ada.accessToken(),
                "{\"reason\":\"SPAM\",\"note\":\"" + "x".repeat(501) + "\"}").getStatus()).isEqualTo(400);

        MockHttpServletResponse sent = api.send(post(url), ada.accessToken(),
                "{\"reason\":\"HARASSMENT\",\"note\":\"  kaba yazıyor  \",\"roomId\":\"" + room + "\"}");
        assertThat(sent.getStatus()).as(sent.getContentAsString()).isEqualTo(201);
        assertThat(jdbc.queryForObject("select reason || '|' || note || '|' || room_id from user_reports where "
                + "reporter_id = ?::uuid and reported_id = ?::uuid and resolved_at is null", String.class, ada.id(), bob.id()))
                .isEqualTo("HARASSMENT|kaba yazıyor|" + room);

        MockHttpServletResponse again = api.send(post(url), ada.accessToken(), "{\"reason\":\"SPAM\"}");
        assertThat(again.getStatus()).isEqualTo(409);
        assertThat(again.getContentAsString()).contains("ALREADY_REPORTED");

        // Resolved by hand: the same person can be reported again; an unknown room is stored as none.
        jdbc.update("update user_reports set resolved_at = now() where reporter_id = ?::uuid", ada.id());
        assertThat(api.send(post(url), ada.accessToken(), "{\"reason\":\"OTHER\",\"note\":\" \",\"roomId\":\""
                + UUID.randomUUID() + "\"}").getStatus()).isEqualTo(201);
        assertThat(jdbc.queryForObject("select count(*) from user_reports where reporter_id = ?::uuid and "
                + "resolved_at is null and room_id is null and note is null", Long.class, ada.id())).isOne();

        MockHttpServletResponse self = api.send(post("/api/v1/users/" + ada.id() + "/reports"), ada.accessToken(),
                "{\"reason\":\"SPAM\"}");
        assertThat(self.getStatus()).isEqualTo(409);
        assertThat(self.getContentAsString()).contains("CANNOT_REPORT_SELF");
        assertThat(api.send(post("/api/v1/users/" + UUID.randomUUID() + "/reports"), ada.accessToken(),
                "{\"reason\":\"SPAM\"}").getStatus()).isEqualTo(404);
    }

    @Test
    void tenReportsADayPerPerson() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        for (int i = 0; i < 11; i++) {
            UUID target = UUID.randomUUID();
            jdbc.update("insert into users (id, email, username, password_hash, created_at) values (?, ?, ?, 'x', now())",
                    target, target + "@example.test", "r" + target.toString().substring(0, 12).replace("-", ""));
            MockHttpServletResponse res = api.send(post("/api/v1/users/" + target + "/reports"), ada.accessToken(),
                    "{\"reason\":\"SPAM\"}");
            assertThat(res.getStatus()).as("report " + (i + 1)).isEqualTo(i < 10 ? 201 : 429);
            if (i == 10) {
                assertThat(Long.parseLong(res.getHeader("Retry-After"))).isBetween(1L, 86_401L);
            }
        }
    }

    @Test
    void inTheExportGoneWithEitherAccountAndAfterTheRetentionPeriod() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        AccountApi.Account cem = api.register();
        api.send(put(BLOCKS + "/" + bob.id()), ada.accessToken(), null);
        api.send(put(BLOCKS + "/" + bob.id()), cem.accessToken(), null);
        api.send(put(BLOCKS + "/" + ada.id()), bob.accessToken(), null);
        for (AccountApi.Account from : new AccountApi.Account[] {ada, cem}) {
            assertThat(api.send(post("/api/v1/users/" + bob.id() + "/reports"), from.accessToken(),
                    "{\"reason\":\"SPAM\",\"note\":\"notum\"}").getStatus()).isEqualTo(201);
        }

        JsonNode export = body(api.send(get("/api/v1/users/me/export"), ada.accessToken(), null));
        assertThat(export.path("blockedUsers").get(0).path("username").asString()).isEqualTo(bob.username());
        assertThat(export.path("reportsSent").get(0).path("note").asString()).isEqualTo("notum");
        JsonNode reported = body(api.send(get("/api/v1/users/me/export"), bob.accessToken(), null));
        assertThat(reported.path("reportsSent").size()).as("not told about reports on them").isZero();

        jdbc.update("update user_reports set created_at = now() - interval '400 days' where reporter_id = ?::uuid", cem.id());
        assertThat(retention.purge().get("user_reports")).isPositive();
        assertThat(jdbc.queryForObject("select count(*) from user_reports where reported_id = ?::uuid", Long.class,
                bob.id())).as("the recent one stays").isOne();

        assertThat(api.send(post("/api/v1/users/me/delete"), bob.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(204);
        assertThat(jdbc.queryForObject("select count(*) from user_blocks where blocker_id = ?::uuid or blocked_id = ?::uuid",
                Long.class, bob.id(), bob.id())).isZero();
        assertThat(jdbc.queryForObject("select count(*) from user_reports where reporter_id = ?::uuid or reported_id = ?::uuid",
                Long.class, bob.id(), bob.id())).isZero();
    }

    private static JsonNode body(MockHttpServletResponse res) throws Exception {
        return JSON.readTree(res.getContentAsString());
    }

    private static JsonNode row(JsonNode list, AccountApi.Account who) {
        for (JsonNode m : list) {
            if (m.path("userId").asString().equals(who.id())) {
                return m;
            }
        }
        throw new AssertionError("not in the list: " + who.username());
    }

    private static void assertHidden(MockHttpServletResponse res) throws Exception {
        assertThat(res.getStatus()).isEqualTo(404);
        assertThat(res.getContentAsString()).contains("PROFILE_HIDDEN");
    }
}
