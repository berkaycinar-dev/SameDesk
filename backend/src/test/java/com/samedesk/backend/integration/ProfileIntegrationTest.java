package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Y8: the profile on the server end to end: defaults, partial update, rules, visibility, rooms, export, deletion. */
@EnabledIfDockerAvailable
class ProfileIntegrationTest extends PostgresIntegrationTest {

    private static final String ME = "/api/v1/users/me/profile";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;

    private static JsonNode body(MockHttpServletResponse res) throws Exception {
        return JSON.readTree(res.getContentAsString());
    }

    @Test
    void defaultsUntilSavedThenOnlyTheFieldsSentChange() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();

        JsonNode fresh = body(api.send(get(ME), ada.accessToken(), null));
        assertThat(fresh.path("updatedAt").isNull()).isTrue();
        assertThat(fresh.path("displayName").isNull()).isTrue();
        assertThat(fresh.path("accent").asString()).isEqualTo("kiremit");
        assertThat(fresh.path("blockOrder").toString()).isEqualTo("[\"stats\",\"calendar\",\"badges\"]");
        assertThat(fresh.path("visibility").asString()).isEqualTo("EVERYONE");

        MockHttpServletResponse saved = api.send(put(ME), ada.accessToken(), """
                {"displayName":"  Ada   Lovelace ","bio":"Tez yazıyorum.","accent":"deniz",
                 "featuredBadges":["streak","hours"],"blockOrder":["badges"],"hiddenBlocks":["calendar"],
                 "workingOn":"sunum taslağı"}""");
        assertThat(saved.getStatus()).as(saved.getContentAsString()).isEqualTo(200);
        JsonNode p = body(saved);
        assertThat(p.path("displayName").asString()).isEqualTo("Ada Lovelace");
        assertThat(p.path("blockOrder").toString()).isEqualTo("[\"badges\",\"stats\",\"calendar\"]");
        assertThat(p.path("updatedAt").asString()).endsWith("Z");

        // Only the bio is sent: everything else stays.
        api.send(put(ME), ada.accessToken(), "{\"bio\":\"\"}");
        JsonNode after = body(api.send(get(ME), ada.accessToken(), null));
        assertThat(after.path("bio").asString()).isEmpty();
        assertThat(after.path("accent").asString()).isEqualTo("deniz");
        assertThat(after.path("workingOn").asString()).isEqualTo("sunum taslağı");
        assertThat(after.path("hiddenBlocks").toString()).isEqualTo("[\"calendar\"]");

        // The user object of the session carries the display name; "" clears it.
        assertThat(body(api.send(get("/api/v1/auth/me"), ada.accessToken(), null)).path("displayName").asString())
                .isEqualTo("Ada Lovelace");
        api.send(put(ME), ada.accessToken(), "{\"displayName\":\"\",\"workingOn\":\"\"}");
        JsonNode cleared = body(api.send(get(ME), ada.accessToken(), null));
        assertThat(cleared.path("displayName").isNull()).isTrue();
        assertThat(cleared.path("workingOn").isNull()).isTrue();
    }

    @Test
    void wrongValuesAre409AndNothingChanges() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        api.send(put(ME), ada.accessToken(), "{\"bio\":\"kalsın\"}");

        String[] bad = {
            "{\"displayName\":\"" + "a".repeat(41) + "\"}",
            "{\"bio\":\"" + "b".repeat(161) + "\"}",
            "{\"workingOn\":\"" + "c".repeat(61) + "\"}",
            "{\"accent\":\"mor\"}",
            "{\"featuredBadges\":[\"streak\",\"hours\",\"pomodoro\",\"goals\"]}",
            "{\"featuredBadges\":[\"uydurma\"]}",
            "{\"blockOrder\":[\"stats\",\"gizli\"]}",
            "{\"displayName\":\"a\\u0007b\"}",
        };
        for (String json : bad) {
            MockHttpServletResponse res = api.send(put(ME), ada.accessToken(), json);
            assertThat(res.getStatus()).as(json).isEqualTo(409);
            assertThat(res.getContentAsString()).contains("INVALID_PROFILE");
        }
        assertThat(api.send(put(ME), ada.accessToken(), "{\"visibility\":\"FRIENDS\"}").getStatus()).isEqualTo(400);
        assertThat(body(api.send(get(ME), ada.accessToken(), null)).path("bio").asString()).isEqualTo("kalsın");

        // An emoji is one character, as on the site: 40 of them fit.
        MockHttpServletResponse emoji = api.send(put(ME), ada.accessToken(),
                "{\"displayName\":\"" + "👋🏽".repeat(40) + "\"}");
        assertThat(emoji.getStatus()).as(emoji.getContentAsString()).isEqualTo(200);
    }

    @Test
    void hiddenBlocksAreLeftOutOfTheResponseNotOnlyOnTheSite() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        String adaUrl = "/api/v1/users/" + ada.username();
        jdbc.update("insert into focus_days (user_id, day, focus_seconds, updated_at) values (?::uuid, current_date, ?, now())",
                ada.id(), 3600);

        JsonNode open = body(api.send(get(adaUrl), bob.accessToken(), null));
        assertThat(open.path("badges").size()).isPositive();
        assertThat(open.path("stats").path("allTimeFocusSeconds").asLong()).isEqualTo(3600);

        // Stats hidden, calendar shown: the calendar's days stay, the stats block's figures go.
        api.send(put(ME), ada.accessToken(), "{\"hiddenBlocks\":[\"stats\",\"badges\"]}");
        JsonNode hidden = body(api.send(get(adaUrl), bob.accessToken(), null));
        assertThat(hidden.path("badges").size()).as("no featured badge earned").isZero();
        assertThat(hidden.path("stats").path("days").size()).isEqualTo(1);
        assertThat(hidden.path("stats").path("allTimeFocusSeconds").asLong()).isZero();
        assertThat(hidden.path("stats").path("currentStreak").asInt()).isZero();

        api.send(put(ME), ada.accessToken(), "{\"hiddenBlocks\":[\"stats\",\"calendar\"]}");
        assertThat(body(api.send(get(adaUrl), bob.accessToken(), null)).path("stats").isNull()).isTrue();

        // The owner still sees everything.
        JsonNode own = body(api.send(get(adaUrl), ada.accessToken(), null));
        assertThat(own.path("badges").size()).isPositive();
        assertThat(own.path("stats").path("allTimeFocusSeconds").asLong()).isEqualTo(3600);
    }

    @Test
    void visibilityIsAppliedToOthers() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        String adaUrl = "/api/v1/users/" + ada.username().toUpperCase();

        api.send(put(ME), ada.accessToken(), "{\"bio\":\"merhaba\",\"workingOn\":\"tez\"}");
        JsonNode seen = body(api.send(get(adaUrl), bob.accessToken(), null));
        assertThat(seen.path("username").asString()).isEqualTo(ada.username());
        assertThat(seen.path("bio").asString()).isEqualTo("merhaba");
        assertThat(seen.path("mine").asBoolean()).isFalse();
        assertThat(seen.has("email")).isFalse();
        assertThat(seen.has("visibility")).isFalse();

        api.send(put(ME), ada.accessToken(), "{\"visibility\":\"ONLY_ME\"}");
        assertHidden(api.send(get(adaUrl), bob.accessToken(), null));
        assertThat(body(api.send(get(adaUrl), ada.accessToken(), null)).path("mine").asBoolean()).isTrue();

        api.send(put(ME), ada.accessToken(), "{\"visibility\":\"ROOMMATES\"}");
        assertHidden(api.send(get(adaUrl), bob.accessToken(), null));

        // Inside the same room now: room mates.
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), ada.accessToken(), "{\"name\":\"Masa\"}"), "id");
        String sessions = "/api/v1/rooms/" + room + "/sessions";
        assertThat(api.send(post(sessions), ada.accessToken(), null).getStatus()).isEqualTo(200);
        assertThat(api.send(post(sessions), bob.accessToken(), null).getStatus()).isEqualTo(200);
        assertThat(api.send(get(adaUrl), bob.accessToken(), null).getStatus()).isEqualTo(200);

        // The room list shows the display name and the working-on line.
        api.send(put(ME), ada.accessToken(), "{\"displayName\":\"Ada L.\"}");
        JsonNode members = body(api.send(get(sessions + "/active"), bob.accessToken(), null));
        JsonNode adaRow = null;
        for (JsonNode m : members) {
            if (m.path("userId").asString().equals(ada.id())) {
                adaRow = m;
            }
        }
        assertThat(adaRow).isNotNull();
        assertThat(adaRow.path("displayName").asString()).isEqualTo("Ada L.");
        assertThat(adaRow.path("workingOn").asString()).isEqualTo("tez");

        // Left the room, no invite room together: hidden again.
        api.send(delete(sessions + "/current"), bob.accessToken(), null);
        assertHidden(api.send(get(adaUrl), bob.accessToken(), null));

        MockHttpServletResponse nobody = api.send(get("/api/v1/users/nobody_here_x"), bob.accessToken(), null);
        assertThat(nobody.getStatus()).isEqualTo(404);
        assertThat(nobody.getContentAsString()).contains("USER_NOT_FOUND");
        assertThat(api.send(get(adaUrl), null, null).getStatus()).isEqualTo(401);
    }

    @Test
    void exportCarriesTheProfileAndDeletionRemovesIt() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        api.send(put(ME), ada.accessToken(),
                "{\"displayName\":\"Ada\",\"bio\":\"hakkımda\",\"featuredBadges\":[\"streak\"],\"workingOn\":\"tez\"}");

        JsonNode export = body(api.send(get("/api/v1/users/me/export"), ada.accessToken(), null));
        assertThat(export.path("profile").path("displayName").asString()).isEqualTo("Ada");
        assertThat(export.path("profile").path("workingOn").asString()).isEqualTo("tez");
        assertThat(export.path("profileSettings").path("bio").asString()).isEqualTo("hakkımda");
        assertThat(export.path("profileSettings").path("featuredBadges").get(0).asString()).isEqualTo("streak");

        assertThat(api.send(post("/api/v1/users/me/delete"), ada.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(204);
        assertThat(jdbc.queryForObject("select count(*) from user_profiles where user_id = ?::uuid", Long.class,
                ada.id())).isZero();
        assertThat(jdbc.queryForObject("select count(*) from users where id = ?::uuid and display_name is null "
                + "and working_on is null", Long.class, ada.id())).isOne();
    }

    private static void assertHidden(MockHttpServletResponse res) throws Exception {
        assertThat(res.getStatus()).isEqualTo(404);
        assertThat(res.getContentAsString()).contains("PROFILE_HIDDEN");
    }
}
