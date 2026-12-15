package com.samedesk.backend.docs;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.samedesk.backend.auth.SecurityConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** With app.docs.enabled=false the controller is not created: the path is simply not there. */
@WebMvcTest(value = ApiDocsController.class, properties = "app.docs.enabled=false")
@Import(SecurityConfig.class)
class ApiDocsDisabledTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private JwtDecoder jwtDecoder;

    @Test
    void answers404WhenTurnedOff() throws Exception {
        mockMvc.perform(get("/api/v1/docs/openapi.yaml")).andExpect(status().isNotFound());
    }
}
