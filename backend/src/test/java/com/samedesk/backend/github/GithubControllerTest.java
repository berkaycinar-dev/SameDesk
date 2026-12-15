package com.samedesk.backend.github;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.samedesk.backend.common.error.GlobalExceptionHandler;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

/** Standalone MockMvc: the HTTP contract of the "integrations" tag. No security filter, services are mocks. */
class GithubControllerTest {

    private static final UUID ME = UUID.randomUUID();

    private final GithubLinkService linkService = mock(GithubLinkService.class);
    private final GithubWebhookService webhookService = mock(GithubWebhookService.class);
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        HandlerMethodArgumentResolver jwtResolver = new HandlerMethodArgumentResolver() {
            @Override
            public boolean supportsParameter(MethodParameter parameter) {
                return Jwt.class.equals(parameter.getParameterType());
            }

            @Override
            public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer mav,
                                          NativeWebRequest request, WebDataBinderFactory binderFactory) {
                return Jwt.withTokenValue("t").header("alg", "HS256").subject(ME.toString()).build();
            }
        };
        mockMvc = MockMvcBuilders.standaloneSetup(new GithubController(linkService, webhookService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setCustomArgumentResolvers(jwtResolver)
                .build();
    }

    @Test
    void statusHasTheContractFields() throws Exception {
        when(linkService.status(ME)).thenReturn(new GithubStatusResponse(true, "alice",
                Instant.parse("2026-12-01T10:00:00Z"), "https://github.com/apps/samedesk/installations/new", false, true, false, false));

        mockMvc.perform(get("/api/v1/integrations/github"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.linked").value(true))
                .andExpect(jsonPath("$.login").value("alice"))
                .andExpect(jsonPath("$.installUrl").value("https://github.com/apps/samedesk/installations/new"))
                .andExpect(jsonPath("$.devMode").value(false))
                .andExpect(jsonPath("$.configured").value(true))
                .andExpect(jsonPath("$.installed").value(false));
    }

    @Test
    void anUnknownInstallationIsNull() throws Exception {
        when(linkService.status(ME)).thenReturn(new GithubStatusResponse(true, "alice",
                Instant.parse("2026-12-01T10:00:00Z"), "https://github.com/apps/samedesk/installations/new", false, true, null, false));

        mockMvc.perform(get("/api/v1/integrations/github"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.installed").doesNotExist());
    }

    @Test
    void theWebhookGetsTheRawBodyAndHeaders() throws Exception {
        String json = "{ \"zen\" : \"spaces matter for the signature\" }";
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        when(webhookService.handle(eq("push"), eq("sha256=abc"), any()))
                .thenReturn(new GithubWebhookService.Reply(200, "ok", 1));

        mockMvc.perform(post("/api/v1/integrations/github/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-GitHub-Event", "push")
                        .header("X-Hub-Signature-256", "sha256=abc")
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("ok"))
                .andExpect(jsonPath("$.credited").value(1));
        verify(webhookService).handle("push", "sha256=abc", body);
    }

    @Test
    void aBadSignatureIsA401() throws Exception {
        when(webhookService.handle(any(), any(), any())).thenReturn(new GithubWebhookService.Reply(401, "bad signature", 0));

        mockMvc.perform(post("/api/v1/integrations/github/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-GitHub-Event", "push")
                        .content("{}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void aWebhookBodyOverTheLimitIs413AndNeverReachesTheService() throws Exception {
        GithubController small = new GithubController(linkService, webhookService, 16);
        MockMvc smallMvc = MockMvcBuilders.standaloneSetup(small).build();

        // Over the limit by the declared length, and by the real length when the header says nothing.
        smallMvc.perform(post("/api/v1/integrations/github/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("x".repeat(17)))
                .andExpect(status().isContentTooLarge())
                .andExpect(jsonPath("$.result").value("payload too large"));
        smallMvc.perform(post("/api/v1/integrations/github/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .with(request -> {
                            request.setContent("x".repeat(40).getBytes(StandardCharsets.UTF_8));
                            request.addHeader("Content-Length", "1");
                            return request;
                        }))
                .andExpect(status().isContentTooLarge());
        org.mockito.Mockito.verifyNoInteractions(webhookService);
    }

    @Test
    void aWebhookBodyExactlyAtTheLimitStillPasses() throws Exception {
        GithubController small = new GithubController(linkService, webhookService, 16);
        when(webhookService.handle(any(), any(), any())).thenReturn(new GithubWebhookService.Reply(200, "ok", 0));

        MockMvcBuilders.standaloneSetup(small).build().perform(post("/api/v1/integrations/github/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("x".repeat(16)))
                .andExpect(status().isOk());
    }
}
