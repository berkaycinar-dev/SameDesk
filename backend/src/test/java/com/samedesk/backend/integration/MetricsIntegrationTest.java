package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** /actuator/prometheus: guarded by the token, and the application's own metrics are in it. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = "app.metrics.token=integration-metrics-token-0123456789")
class MetricsIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    private MockHttpServletResponse scrape(String authorization) throws Exception {
        var request = get("/actuator/prometheus");
        if (authorization != null) {
            request.header("Authorization", authorization);
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    @Test
    void theScrapeNeedsTheMetricsTokenNotAUserToken() throws Exception {
        assertThat(scrape(null).getStatus()).isEqualTo(401);
        assertThat(scrape("Bearer wrong").getStatus()).isEqualTo(401);
        AccountApi.Account user = new AccountApi(mvc).register();
        assertThat(scrape("Bearer " + user.accessToken()).getStatus()).isEqualTo(401);
    }

    @Test
    void theScrapeHasTheApplicationMetrics() throws Exception {
        mvc.perform(post("/api/v1/auth/login").contentType("application/json")
                .content("{\"email\":\"nobody@example.test\",\"password\":\"wrong-password-1\"}"));

        MockHttpServletResponse res = scrape("Bearer integration-metrics-token-0123456789");
        assertThat(res.getStatus()).as(res.getContentAsString() + res.getHeaderNames()).isEqualTo(200);
        String body = res.getContentAsString();
        assertThat(body)
                .contains("samedesk_rooms_active")
                .contains("samedesk_stomp_connections")
                .contains("samedesk_auth_login_failures_total")
                .contains("samedesk_ratelimit_rejected_total{")
                .contains("http_server_requests_seconds_count")
                .contains("hikaricp_connections")
                .contains("application=\"samedesk-backend\"");
        assertThat(body).doesNotContain("nobody@example.test");
    }
}
