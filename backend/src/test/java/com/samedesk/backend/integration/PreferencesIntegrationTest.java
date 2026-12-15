package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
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

/** Y6: preferences end to end (real database): empty default, replace, isolation, validation, export, deletion. */
@EnabledIfDockerAvailable
class PreferencesIntegrationTest extends PostgresIntegrationTest {

    private static final String URL = "/api/v1/users/me/preferences";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private JsonNode body(MockHttpServletResponse res) throws Exception {
        return JSON.readTree(res.getContentAsString());
    }

    @Test
    void emptyUntilSavedThenReplacedWholeAndPrivateToThePerson() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();

        JsonNode empty = body(api.send(get(URL), ada.accessToken(), null));
        assertThat(empty.path("preferences").isObject()).isTrue();
        assertThat(empty.path("preferences").size()).isZero();
        assertThat(empty.path("updatedAt").isNull()).isTrue();

        MockHttpServletResponse first = api.send(put(URL), ada.accessToken(),
                "{\"theme\":\"dark\",\"unknownKey\":{\"x\":[1,2,3]},\"room\":{\"preset\":\"25-5\"}}");
        assertThat(first.getStatus()).as(first.getContentAsString()).isEqualTo(200);
        JsonNode saved = body(first);
        assertThat(saved.path("updatedAt").asString()).endsWith("Z");
        assertThat(saved.path("preferences").path("unknownKey").path("x").get(2).asInt()).isEqualTo(3);

        JsonNode read = body(api.send(get(URL), ada.accessToken(), null));
        assertThat(read.path("preferences")).isEqualTo(saved.path("preferences"));
        assertThat(read.path("updatedAt").asString()).isEqualTo(saved.path("updatedAt").asString());

        // PUT replaces the whole document: the old keys are gone.
        api.send(put(URL), ada.accessToken(), "{\"language\":\"tr\"}");
        JsonNode replaced = body(api.send(get(URL), ada.accessToken(), null)).path("preferences");
        assertThat(replaced.has("theme")).isFalse();
        assertThat(replaced.path("language").asString()).isEqualTo("tr");
        assertThat(jdbc.queryForObject("select count(*) from user_preferences where user_id = ?::uuid", Long.class,
                ada.id())).isEqualTo(1L);

        // Another person still sees nothing of it.
        assertThat(body(api.send(get(URL), bob.accessToken(), null)).path("preferences").size()).isZero();
    }

    @Test
    void invalidDocumentsAreRefusedAndTheOldOneStays() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        api.send(put(URL), ada.accessToken(), "{\"keep\":true}");

        String tooDeep = "{\"a\":".repeat(9) + "{}" + "}".repeat(9);
        String tooBig = "{\"k\":\"" + "a".repeat(16 * 1024) + "\"}";
        for (String bad : new String[] {"[]", "\"text\"", "5", "null", tooDeep, tooBig}) {
            MockHttpServletResponse res = api.send(put(URL), ada.accessToken(), bad);
            assertThat(res.getStatus()).as(bad.substring(0, Math.min(20, bad.length()))).isEqualTo(409);
            assertThat(res.getContentAsString()).contains("INVALID_PREFERENCES");
        }
        assertThat(api.send(put(URL), ada.accessToken(), "{oops").getStatus()).isEqualTo(400);
        assertThat(body(api.send(get(URL), ada.accessToken(), null)).path("preferences").path("keep").asBoolean())
                .isTrue();
    }

    @Test
    void signedOutRequestsAre401() throws Exception {
        AccountApi api = new AccountApi(mvc);
        assertThat(api.send(get(URL), null, null).getStatus()).isEqualTo(401);
        assertThat(api.send(put(URL), null, "{}").getStatus()).isEqualTo(401);
    }

    @Test
    void theExportCarriesThePreferencesAndDeletingTheAccountRemovesThem() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();

        JsonNode before = body(api.send(get("/api/v1/users/me/export"), ada.accessToken(), null));
        assertThat(before.path("preferences").isNull()).isTrue();

        api.send(put(URL), ada.accessToken(), "{\"theme\":\"dark\",\"n\":{\"a\":1}}");
        JsonNode export = body(api.send(get("/api/v1/users/me/export"), ada.accessToken(), null));
        assertThat(export.path("preferences").path("data").path("theme").asString()).isEqualTo("dark");
        assertThat(export.path("preferences").path("data").path("n").path("a").asInt()).isEqualTo(1);
        assertThat(export.path("preferences").path("updatedAt").asString()).endsWith("Z");

        assertThat(api.send(post("/api/v1/users/me/delete"), ada.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(204);
        assertThat(jdbc.queryForObject("select count(*) from user_preferences where user_id = ?::uuid", Long.class,
                ada.id())).isZero();
    }
}
