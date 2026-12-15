package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** "Sign out everywhere" ends access tokens at once through the token version (report item 20). */
@EnabledIfDockerAvailable
class SignOutEverywhereIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void logoutAllEndsEveryAccessAndRefreshTokenOfTheUser() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account me = api.register();
        AccountApi.Account other = api.register();
        // A second device of the same account.
        String secondDevice = AccountApi.field(api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + me.email() + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}"), "accessToken");
        assertThat(api.send(get("/api/v1/auth/me"), secondDevice, null).getStatus()).isEqualTo(200);

        assertThat(api.send(post("/api/v1/auth/logout-all"), me.accessToken(), null).getStatus()).isEqualTo(204);

        assertThat(api.send(get("/api/v1/auth/me"), me.accessToken(), null).getStatus()).isEqualTo(401);
        assertThat(api.send(get("/api/v1/auth/me"), secondDevice, null).getStatus()).isEqualTo(401);
        assertThat(api.send(post("/api/v1/auth/refresh"), null, "{\"refreshToken\":\"" + me.refreshToken() + "\"}")
                .getStatus()).isEqualTo(401);
        // Someone else is not touched.
        assertThat(api.send(get("/api/v1/auth/me"), other.accessToken(), null).getStatus()).isEqualTo(200);

        // Signing in again works, with the new version.
        String fresh = AccountApi.field(api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + me.email() + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}"), "accessToken");
        assertThat(api.send(get("/api/v1/auth/me"), fresh, null).getStatus()).isEqualTo(200);
    }
}
