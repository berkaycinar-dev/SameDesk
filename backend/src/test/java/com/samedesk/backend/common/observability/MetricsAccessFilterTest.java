package com.samedesk.backend.common.observability;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class MetricsAccessFilterTest {

    private MockHttpServletResponse run(String token, String authorization, String path) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
        request.setRequestURI(path);
        if (authorization != null) {
            request.addHeader("Authorization", authorization);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = new MockFilterChain();
        new MetricsAccessFilter(token).doFilter(request, response, chain);
        return response;
    }

    @Test
    void withoutAConfiguredTokenThePathDoesNotExist() throws Exception {
        assertThat(run("", "Bearer anything", "/actuator/prometheus").getStatus()).isEqualTo(404);
        assertThat(run(null, null, "/actuator/prometheus").getStatus()).isEqualTo(404);
    }

    @Test
    void aMissingOrWrongTokenIsRefused() throws Exception {
        assertThat(run("secret-value", null, "/actuator/prometheus").getStatus()).isEqualTo(401);
        assertThat(run("secret-value", "Bearer other", "/actuator/prometheus").getStatus()).isEqualTo(401);
        assertThat(run("secret-value", "secret-value", "/actuator/prometheus").getStatus()).isEqualTo(401);
    }

    @Test
    void theRightTokenPasses() throws Exception {
        assertThat(run("secret-value", "Bearer secret-value", "/actuator/prometheus").getStatus()).isEqualTo(200);
    }

    @Test
    void otherPathsAreNotTouched() throws Exception {
        assertThat(run("", null, "/actuator/health").getStatus()).isEqualTo(200);
    }
}
