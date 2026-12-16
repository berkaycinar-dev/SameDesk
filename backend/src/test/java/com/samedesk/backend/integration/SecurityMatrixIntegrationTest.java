package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * Which endpoints are public, checked against the real security chain: every controller endpoint is called without
 * a token. The public ones are listed here on purpose; a new public endpoint (or a forgotten one) breaks this test.
 */
@EnabledIfDockerAvailable
class SecurityMatrixIntegrationTest extends PostgresIntegrationTest {

    /** "METHOD path" of every endpoint reachable without a token. */
    private static final Set<String> PUBLIC = Set.of(
            "GET /api/v1/ping",
            "GET /api/v1/docs/openapi.yaml",
            "POST /api/v1/auth/register",
            "POST /api/v1/auth/login",
            "POST /api/v1/auth/refresh",
            "POST /api/v1/auth/logout",
            // Signed-out flows from an e-mail link.
            "POST /api/v1/auth/password/forgot",
            "POST /api/v1/auth/password/reset",
            "POST /api/v1/auth/email/verify",
            // Sign in with Google: on or off, start, finish (the one-time state and Google's id_token are the proof).
            "GET /api/v1/auth/google",
            "POST /api/v1/auth/google/start",
            "POST /api/v1/auth/google/login",
            // Sign-up form: is this user name free?
            "GET /api/v1/users/username-availability",
            // Invite link preview: a signed-out person sees the room before signing up (limited per IP).
            "GET /api/v1/rooms/invite/{code}",
            // GitHub calls it; trusted only through its HMAC signature.
            "POST /api/v1/integrations/github/webhook");

    @Autowired
    MockMvc mvc;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    @Test
    void everyEndpointButTheListedOnesNeedsAToken() throws Exception {
        Set<String> endpoints = endpoints();
        assertThat(endpoints).as("the public list names real endpoints").containsAll(PUBLIC);

        List<String> wrong = new ArrayList<>();
        for (String endpoint : endpoints) {
            MockHttpServletResponse res = call(endpoint, null);
            boolean refused = isTokenRefusal(res);
            if (PUBLIC.contains(endpoint) == refused) {
                wrong.add(endpoint + " -> " + res.getStatus() + " " + res.getContentAsString());
            }
        }
        assertThat(wrong).isEmpty();
    }

    @Test
    void aForgedTokenIsRefusedEverywhereThatNeedsOne() throws Exception {
        String forged = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
        List<String> wrong = new ArrayList<>();
        for (String endpoint : endpoints()) {
            if (!PUBLIC.contains(endpoint) && !isTokenRefusal(call(endpoint, forged))) {
                wrong.add(endpoint);
            }
        }
        assertThat(wrong).isEmpty();
    }

    @Test
    void healthIsPublicButActuatorDetailsAreNot() throws Exception {
        assertThat(mvc.perform(get("/actuator/health")).andReturn().getResponse().getStatus()).isEqualTo(200);
        assertThat(mvc.perform(get("/actuator/health/readiness")).andReturn().getResponse().getStatus()).isEqualTo(200);
        assertThat(mvc.perform(get("/actuator/info")).andReturn().getResponse().getStatus()).isEqualTo(200);
        // Not exposed at all: 404 for an anonymous caller would also be fine, but never 200.
        for (String hidden : List.of("/actuator/env", "/actuator/beans", "/actuator/metrics", "/actuator/heapdump")) {
            assertThat(mvc.perform(get(hidden)).andReturn().getResponse().getStatus()).as(hidden).isNotEqualTo(200);
        }
    }

    @Test
    void aRealTokenPasses() throws Exception {
        String name = "m" + UUID.randomUUID().toString().substring(0, 8);
        String body = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + name + "@example.test\",\"username\":\"" + name
                                + "\",\"password\":\"correct-horse-9\"}"))
                .andReturn().getResponse().getContentAsString();
        String token = body.replaceAll(".*\"accessToken\":\"([^\"]+)\".*", "$1");

        MockHttpServletResponse me = call("GET /api/v1/auth/me", token);
        assertThat(me.getStatus()).isEqualTo(200);
        assertThat(me.getContentAsString()).contains(name);
    }

    /** The security chain's answer: 401 with WWW-Authenticate: Bearer and code UNAUTHENTICATED. */
    private static boolean isTokenRefusal(MockHttpServletResponse res) throws Exception {
        return res.getStatus() == 401 && "Bearer".equals(res.getHeader("WWW-Authenticate"))
                && res.getContentAsString().contains("\"code\":\"UNAUTHENTICATED\"");
    }

    private MockHttpServletResponse call(String endpoint, String token) throws Exception {
        String[] parts = endpoint.split(" ", 2);
        String path = parts[1].replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
        var builder = request(HttpMethod.valueOf(parts[0]), path)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}");
        if (token != null) {
            builder.header("Authorization", "Bearer " + token);
        }
        return mvc.perform(builder).andReturn().getResponse();
    }

    /** Every "METHOD path" the controllers map (only /api/ paths; Spring's own error page is left out). */
    private Set<String> endpoints() {
        Set<String> out = new TreeSet<>();
        mappings.getHandlerMethods().keySet().forEach(info -> {
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String path : info.getPatternValues()) {
                if (!path.startsWith("/api/")) {
                    continue;
                }
                for (RequestMethod m : methods) {
                    out.add(m.name() + " " + path);
                }
            }
        });
        assertThat(out).hasSizeGreaterThan(20);
        return out;
    }
}
