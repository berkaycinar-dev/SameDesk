package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.samedesk.backend.google.FakeGoogle;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** V39: where a new account came from is kept at the sign-up (password or Google), exported and deleted with it. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = {
        "app.google.client-id=" + FakeGoogle.CLIENT_ID,
        "app.google.client-secret=test-secret",
        "app.google.redirect-uri=http://localhost:5173/google-giris"
})
@Import(GoogleSignInIntegrationTest.FakeGoogleConfig.class)
class SignupSourceIntegrationTest extends PostgresIntegrationTest {

    private static final FakeGoogle GOOGLE = GoogleSignInIntegrationTest.FakeGoogleConfig.GOOGLE;

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;

    @Test
    void aSignUpKeepsItsSourceAndOnlyTheNameOfTheSite() throws Exception {
        String name = register(",\"source\":{\"utmSource\":\" Instagram \",\"utmMedium\":\"story\",\"utmCampaign\":null,"
                + "\"referrer\":\"instagram.com\"}");
        assertThat(source(name)).containsEntry("utm_source", "instagram").containsEntry("utm_medium", "story")
                .containsEntry("utm_campaign", null).containsEntry("referrer_host", "instagram.com");
    }

    @Test
    void valuesThatDoNotFitAreDroppedAndNeverStopASignUp() throws Exception {
        String name = register(",\"source\":{\"utmSource\":\"ada@example.com\",\"utmMedium\":\"" + "x".repeat(500)
                + "\",\"utmCampaign\":\"<script>\",\"referrer\":\"https://example.com/private?token=1\"}");
        assertThat(source(name).values()).containsOnlyNulls();
    }

    @Test
    void anAccountWhoseClientSentNothingHasNoRow() throws Exception {
        assertThat(rows(register(""))).isEmpty();
    }

    @Test
    void aGoogleSignUpKeepsItsSourceAndALaterSignInDoesNotChangeIt() throws Exception {
        String sub = "g" + UUID.randomUUID();
        String email = "s" + UUID.randomUUID().toString().substring(0, 8) + "@gmail.com";
        String token = google(sub, email, "linkedin");
        google(sub, email, "instagram");
        String name = jdbc.queryForObject("select username from users where email = ?", String.class, email);
        assertThat(source(name)).containsEntry("utm_source", "linkedin");

        String export = new AccountApi(mvc).send(get("/api/v1/users/me/export"), token, null).getContentAsString();
        assertThat(export).contains("\"signupSource\":{").contains("\"utmSource\":\"linkedin\"");
    }

    @Test
    void deletingTheAccountDeletesItsSource() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String name = register(",\"source\":{\"utmSource\":\"instagram\"}");
        UUID id = jdbc.queryForObject("select id from users where username = ?", UUID.class, name);
        MockHttpServletResponse login = api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + name + "@example.test\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
        MockHttpServletResponse gone = api.send(post("/api/v1/users/me/delete"), AccountApi.field(login, "accessToken"),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(gone.getStatus()).as(gone.getContentAsString()).isEqualTo(204);
        assertThat(jdbc.queryForObject("select count(*) from signup_sources where user_id = ?", Integer.class, id)).isZero();
    }

    private String register(String source) throws Exception {
        String name = "s" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        MockHttpServletResponse res = new AccountApi(mvc).send(post("/api/v1/auth/register"), null,
                "{\"email\":\"" + name + "@example.test\",\"username\":\"" + name + "\",\"password\":\""
                        + AccountApi.PASSWORD + "\"" + source + "}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(201);
        return name;
    }

    private String google(String sub, String email, String utmSource) throws Exception {
        AccountApi api = new AccountApi(mvc);
        MockHttpServletResponse start = api.send(post("/api/v1/auth/google/start"), null, null);
        String code = GOOGLE.approve(AccountApi.field(start, "url"), sub, email);
        MockHttpServletResponse res = api.send(post("/api/v1/auth/google/login"), null, "{\"code\":\"" + code
                + "\",\"state\":\"" + AccountApi.field(start, "state") + "\",\"source\":{\"utmSource\":\"" + utmSource + "\"}}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return AccountApi.field(res, "accessToken");
    }

    private Map<String, Object> source(String username) {
        return rows(username).getFirst();
    }

    private List<Map<String, Object>> rows(String username) {
        return jdbc.queryForList("""
                select s.utm_source, s.utm_medium, s.utm_campaign, s.referrer_host
                from signup_sources s join users u on u.id = s.user_id where u.username = ?""", username);
    }
}
