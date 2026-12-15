package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/** Small HTTP helper for the account integration tests: register, send with a token, read a JSON field. */
final class AccountApi {

    static final String PASSWORD = "correct-horse-9";

    private final MockMvc mvc;

    AccountApi(MockMvc mvc) {
        this.mvc = mvc;
    }

    /** A new account with fresh names; returns the register answer (tokens and user). */
    Account register() throws Exception {
        String name = "a" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String email = name + "@example.test";
        MockHttpServletResponse res = send(MockMvcRequestBuilders.post("/api/v1/auth/register"), null,
                "{\"email\":\"" + email + "\",\"username\":\"" + name + "\",\"password\":\"" + PASSWORD + "\"}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(201);
        return new Account(field(res, "id"), email, name, field(res, "accessToken"), field(res, "refreshToken"));
    }

    MockHttpServletResponse send(MockHttpServletRequestBuilder request, String token, String json) throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (json != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json);
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    static String field(MockHttpServletResponse res, String name) throws Exception {
        String body = res.getContentAsString();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"" + name + "\":\"([^\"]*)\"").matcher(body);
        assertThat(m.find()).as(name + " in " + body).isTrue();
        return m.group(1);
    }

    record Account(String id, String email, String username, String accessToken, String refreshToken) {
    }
}
