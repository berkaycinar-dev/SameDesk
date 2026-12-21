package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.samedesk.backend.google.FakeGoogle;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * Rapor 2, 1.6: with reauth-max-age-minutes set, a Google re-authentication counts only after a recent Google
 * sign-in (auth_time). An old browser session at Google, or a token without auth_time, gives no password stand-in.
 */
@EnabledIfDockerAvailable
@TestPropertySource(properties = {
        "app.google.client-id=" + FakeGoogle.CLIENT_ID,
        "app.google.client-secret=test-secret",
        "app.google.redirect-uri=http://localhost:5173/google-giris",
        "app.google.reauth-max-age-minutes=5"
})
@Import(GoogleSignInIntegrationTest.FakeGoogleConfig.class)
class GoogleReauthFreshnessIntegrationTest extends PostgresIntegrationTest {

    private static final FakeGoogle GOOGLE = GoogleSignInIntegrationTest.FakeGoogleConfig.GOOGLE;

    @Autowired
    MockMvc mvc;

    private static String fresh(String prefix) {
        return prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    }

    private static String callback(String code, String state) {
        return "{\"code\":\"" + code + "\",\"state\":\"" + state + "\"}";
    }

    private static Map<String, String> started(MockHttpServletResponse res) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return Map.of("url", AccountApi.field(res, "url"), "state", AccountApi.field(res, "state"));
    }

    /** One REAUTH round; authTime null = Google sent no auth_time. */
    private MockHttpServletResponse reauth(AccountApi api, String token, String sub, String email, Instant authTime)
            throws Exception {
        Map<String, String> start = started(api.send(post("/api/v1/users/me/google/start"), token, "{\"purpose\":\"REAUTH\"}"));
        assertThat(FakeGoogle.query(start.get("url")).get("claims")).contains("auth_time");
        var claims = FakeGoogle.claims(sub, email, FakeGoogle.query(start.get("url")).get("nonce"));
        if (authTime != null) {
            claims.claim("auth_time", authTime.getEpochSecond());
        }
        String code = GOOGLE.approve(start.get("url"), GOOGLE.token(claims), true);
        return api.send(post("/api/v1/users/me/google/reauth"), token, callback(code, start.get("state")));
    }

    @Test
    void onlyARecentGoogleSignInStandsInForThePassword() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String sub = fresh("g");
        String email = fresh("fr") + "@gmail.test";
        Map<String, String> login = started(api.send(post("/api/v1/auth/google/start"), null, null));
        String loginCode = GOOGLE.approve(login.get("url"), sub, email);
        MockHttpServletResponse signUp = api.send(post("/api/v1/auth/google/login"), null,
                callback(loginCode, login.get("state")));
        assertThat(signUp.getStatus()).as(signUp.getContentAsString()).isEqualTo(200);
        String token = AccountApi.field(signUp, "accessToken");

        MockHttpServletResponse old = reauth(api, token, sub, email, Instant.now().minusSeconds(3600));
        assertThat(old.getStatus()).isEqualTo(409);
        assertThat(old.getContentAsString()).contains("GOOGLE_REAUTH_STALE");

        assertThat(reauth(api, token, sub, email, null).getContentAsString())
                .as("no auth_time counts as old").contains("GOOGLE_REAUTH_STALE");

        MockHttpServletResponse recent = reauth(api, token, sub, email, Instant.now().minusSeconds(30));
        assertThat(recent.getStatus()).as(recent.getContentAsString()).isEqualTo(200);
        assertThat(AccountApi.field(recent, "reauthToken")).isNotBlank();
    }
}
