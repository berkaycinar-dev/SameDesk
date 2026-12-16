package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** No GOOGLE_* settings (the default): the app starts, says the feature is off and refuses to start a sign-in. */
@EnabledIfDockerAvailable
class GoogleSignInDisabledIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void withoutAClientTheFeatureIsOffAndNothingElseBreaks() throws Exception {
        AccountApi api = new AccountApi(mvc);
        MockHttpServletResponse status = api.send(get("/api/v1/auth/google"), null, null);
        assertThat(status.getStatus()).isEqualTo(200);
        assertThat(status.getContentAsString()).contains("\"enabled\":false");

        MockHttpServletResponse start = api.send(post("/api/v1/auth/google/start"), null, null);
        assertThat(start.getStatus()).isEqualTo(503);
        assertThat(start.getContentAsString()).contains("GOOGLE_NOT_CONFIGURED");
        assertThat(api.send(post("/api/v1/auth/google/login"), null, "{\"code\":\"c\",\"state\":\"s\"}").getStatus())
                .isEqualTo(503);

        // password accounts are as before, and report it
        AccountApi.Account ada = api.register();
        MockHttpServletResponse me = api.send(get("/api/v1/auth/me"), ada.accessToken(), null);
        assertThat(me.getContentAsString()).contains("\"hasPassword\":true", "\"googleLinked\":false");
        assertThat(api.send(post("/api/v1/users/me/google/start"), ada.accessToken(),
                "{\"purpose\":\"LINK\",\"currentPassword\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(503);
    }
}
