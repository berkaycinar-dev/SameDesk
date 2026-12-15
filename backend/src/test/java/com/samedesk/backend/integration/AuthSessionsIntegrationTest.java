package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Signed-in devices (report item 43): list, sign out of one device, sign out of the others, logout. */
@EnabledIfDockerAvailable
class AuthSessionsIntegrationTest extends PostgresIntegrationTest {

    private static final String PHONE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;

    @Test
    void devicesAreListedAndCanBeSignedOutOneByOne() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account laptop = api.register();
        String[] phone = login(api, laptop, PHONE_UA);
        String[] tablet = login(api, laptop, null);

        JsonNode list = JSON.readTree(api.send(get("/api/v1/auth/sessions"), phone[0], null).getContentAsString());
        assertThat(list).hasSize(3);
        // Most recently used first: the tablet signed in last.
        assertThat(list.get(0).path("id").asString()).isEqualTo(sessionOf(api, tablet[0]));
        JsonNode current = java.util.stream.StreamSupport.stream(list.spliterator(), false)
                .filter(s -> s.path("current").asBoolean()).toList().getFirst();
        assertThat(current.path("id").asString()).isEqualTo(sessionOf(api, phone[0]));
        assertThat(current.path("device").asString()).isEqualTo("Chrome · Android");
        assertThat(list.toString()).doesNotContain("refresh").contains("Bilinmeyen cihaz");

        // The phone signs the tablet out: its access token, refresh token and listing end at once.
        String tabletId = sessionOf(api, tablet[0]);
        assertThat(api.send(delete("/api/v1/auth/sessions/" + tabletId), phone[0], null).getStatus()).isEqualTo(204);
        assertThat(api.send(get("/api/v1/auth/me"), tablet[0], null).getStatus()).isEqualTo(401);
        assertThat(refresh(api, tablet[1]).getStatus()).isEqualTo(401);
        assertThat(api.send(get("/api/v1/auth/me"), laptop.accessToken(), null).getStatus()).isEqualTo(200);
        assertThat(api.send(delete("/api/v1/auth/sessions/" + tabletId), phone[0], null).getStatus()).isEqualTo(404);

        // Someone else's session is not found either.
        AccountApi.Account other = api.register();
        MockHttpServletResponse foreign = api.send(delete("/api/v1/auth/sessions/" + sessionOf(api, phone[0])),
                other.accessToken(), null);
        assertThat(foreign.getStatus()).isEqualTo(404);
        assertThat(foreign.getContentAsString()).contains("AUTH_SESSION_NOT_FOUND");

        // A refresh keeps the device: same session, still one entry for it.
        MockHttpServletResponse refreshed = refresh(api, phone[1]);
        assertThat(refreshed.getStatus()).isEqualTo(200);
        String phoneAccess = AccountApi.field(refreshed, "accessToken");
        assertThat(sessionOf(api, phoneAccess)).isEqualTo(sessionOf(api, phone[0]));
        assertThat(JSON.readTree(api.send(get("/api/v1/auth/sessions"), phoneAccess, null).getContentAsString()))
                .hasSize(2);

        // Sign out the others: only the phone stays.
        assertThat(api.send(post("/api/v1/auth/sessions/revoke-others"), phoneAccess, null).getStatus()).isEqualTo(204);
        assertThat(api.send(get("/api/v1/auth/me"), laptop.accessToken(), null).getStatus()).isEqualTo(401);
        assertThat(refresh(api, laptop.refreshToken()).getStatus()).isEqualTo(401);
        assertThat(JSON.readTree(api.send(get("/api/v1/auth/sessions"), phoneAccess, null).getContentAsString()))
                .hasSize(1);

        // Logout ends the device's session, so its access token stops too.
        String phoneRefresh = AccountApi.field(refreshed, "refreshToken");
        assertThat(api.send(post("/api/v1/auth/logout"), null, "{\"refreshToken\":\"" + phoneRefresh + "\"}")
                .getStatus()).isEqualTo(204);
        assertThat(api.send(get("/api/v1/auth/me"), phoneAccess, null).getStatus()).isEqualTo(401);
    }

    private String[] login(AccountApi api, AccountApi.Account account, String userAgent) throws Exception {
        var request = post("/api/v1/auth/login");
        if (userAgent != null) {
            request.header("User-Agent", userAgent);
        }
        MockHttpServletResponse res = api.send(request, null,
                "{\"email\":\"" + account.email() + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(res.getStatus()).isEqualTo(200);
        return new String[] {AccountApi.field(res, "accessToken"), AccountApi.field(res, "refreshToken")};
    }

    private MockHttpServletResponse refresh(AccountApi api, String refreshToken) throws Exception {
        return api.send(post("/api/v1/auth/refresh"), null, "{\"refreshToken\":\"" + refreshToken + "\"}");
    }

    /** The session id inside an access token (claim sid; the payload is plain base64url JSON). */
    private static String sessionOf(AccountApi api, String accessToken) throws Exception {
        String payload = new String(java.util.Base64.getUrlDecoder().decode(accessToken.split("\\.")[1]),
                java.nio.charset.StandardCharsets.UTF_8);
        return UUID.fromString(JSON.readTree(payload).path("sid").asString()).toString();
    }
}
