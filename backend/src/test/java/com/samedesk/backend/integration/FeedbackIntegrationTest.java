package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.samedesk.backend.retention.RetentionService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** POST /feedback (W19): signed in only, validated, limited per person, kept in the export, gone with the account. */
@EnabledIfDockerAvailable
class FeedbackIntegrationTest extends PostgresIntegrationTest {

    private static final String URL = "/api/v1/feedback";

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    RetentionService retention;

    private static String body(String message, String category) {
        return "{\"message\":\"" + message + "\"" + (category == null ? "" : ",\"category\":\"" + category + "\"")
                + ",\"page\":\"yardim\"}";
    }

    @Test
    void storesTrimmedMessagesOfSignedInPeopleOnly() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();

        assertThat(api.send(post(URL), null, body("Bu bir deneme mesajıdır", "idea")).getStatus()).isEqualTo(401);
        assertThat(api.send(post(URL), ada.accessToken(), body("kısa", "idea")).getStatus()).as("too short").isEqualTo(400);
        assertThat(api.send(post(URL), ada.accessToken(), body("   " + "x".repeat(1001), null)).getStatus())
                .as("too long").isEqualTo(400);
        assertThat(api.send(post(URL), ada.accessToken(), body("Bu bir deneme mesajıdır", "rant")).getStatus())
                .as("unknown category").isEqualTo(400);

        MockHttpServletResponse ok = api.send(post(URL), ada.accessToken(), body("  Bu bir deneme mesajıdır  ", "bug"));
        assertThat(ok.getStatus()).as(ok.getContentAsString()).isEqualTo(201);
        assertThat(AccountApi.field(ok, "createdAt")).endsWith("Z");
        assertThat(jdbc.queryForObject("select message || '|' || category || '|' || page from feedback where user_id = ?::uuid",
                String.class, ada.id())).isEqualTo("Bu bir deneme mesajıdır|bug|yardim");

        MockHttpServletResponse noCategory = api.send(post(URL), ada.accessToken(), "{\"message\":\"Kategorisiz bir mesaj\"}");
        assertThat(noCategory.getStatus()).isEqualTo(201);
    }

    @Test
    void fiveAnHourPerPersonThenRetryAfter() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        for (int i = 0; i < 5; i++) {
            assertThat(api.send(post(URL), ada.accessToken(), body("Mesaj numara " + i + " burada", "other")).getStatus())
                    .isEqualTo(201);
        }
        MockHttpServletResponse blocked = api.send(post(URL), ada.accessToken(), body("Altıncı mesaj burada", "other"));
        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(blocked.getContentAsString()).contains("RATE_LIMITED");
        assertThat(Long.parseLong(blocked.getHeader("Retry-After"))).isBetween(1L, 3601L);
        assertThat(api.send(post(URL), bob.accessToken(), body("Bob da yazabilir", "idea")).getStatus())
                .as("the limit is per person").isEqualTo(201);

        // An hour later the oldest message no longer counts.
        jdbc.update("update feedback set created_at = now() - interval '61 minutes' where user_id = ?::uuid", ada.id());
        assertThat(api.send(post(URL), ada.accessToken(), body("Bir saat sonra yine", "other")).getStatus()).isEqualTo(201);
    }

    @Test
    void inTheExportGoneWithTheAccountAndAfterTheRetentionPeriod() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        api.send(post(URL), ada.accessToken(), body("Dışa aktarmada görünmeli", "idea"));
        MockHttpServletResponse export = api.send(get("/api/v1/users/me/export"), ada.accessToken(), null);
        assertThat(export.getContentAsString()).contains("\"feedback\":[{").contains("Dışa aktarmada görünmeli");

        jdbc.update("insert into feedback (id, user_id, message, created_at) values (gen_random_uuid(), ?::uuid, "
                + "'çok eski bir mesaj', now() - interval '400 days')", ada.id());
        assertThat(retention.purge().get("feedback")).isPositive();
        assertThat(jdbc.queryForObject("select count(*) from feedback where user_id = ?::uuid", Long.class, ada.id())).isOne();

        MockHttpServletResponse gone = api.send(post("/api/v1/users/me/delete"), ada.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(gone.getStatus()).isEqualTo(204);
        assertThat(jdbc.queryForObject("select count(*) from feedback where user_id = ?::uuid", Long.class, ada.id())).isZero();
    }
}
