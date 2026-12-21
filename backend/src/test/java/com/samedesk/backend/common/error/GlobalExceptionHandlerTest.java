package com.samedesk.backend.common.error;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Every error, also Spring MVC's own and unexpected ones, comes back as ErrorResponse with a code. */
class GlobalExceptionHandlerTest {

    enum Scope { PUBLIC, MINE }

    record Body(@NotBlank String name) {
    }

    @RestController
    static class Probe {

        @PostMapping("/probe/body")
        String body(@Valid @RequestBody Body body) {
            return body.name();
        }

        @GetMapping("/probe/list")
        String list(@RequestParam Scope scope) {
            return scope.name();
        }

        @GetMapping("/probe/item/{id}")
        String item(@PathVariable UUID id) {
            return id.toString();
        }

        @GetMapping("/probe/conflict")
        String conflict() {
            throw new DataIntegrityViolationException("duplicate key value violates unique constraint \"secret_idx\"");
        }

        @GetMapping("/probe/optimistic")
        String optimistic() {
            throw new org.springframework.dao.OptimisticLockingFailureException("row 42 was updated by another tx");
        }

        @GetMapping("/probe/constraint")
        String constraint() {
            throw new jakarta.validation.ConstraintViolationException("bad", java.util.Set.of());
        }

        @GetMapping("/probe/off")
        String off() {
            throw new ServiceUnavailableException("MAIL_DISABLED", "E-mail is not set up on this server.");
        }

        @GetMapping("/probe/boom")
        String boom() {
            throw new IllegalStateException("internal detail that must not leak");
        }
    }

    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new Probe())
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();

    @Test
    void optimisticLockFailureIsConflictNotServerError() throws Exception {
        mvc.perform(get("/probe/optimistic"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"))
                .andExpect(jsonPath("$.detail").value(Matchers.not(Matchers.containsString("row 42"))));
    }

    @Test
    void constraintViolationIsBadRequest() throws Exception {
        mvc.perform(get("/probe/constraint"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void brokenJsonIsMalformedRequest() throws Exception {
        mvc.perform(post("/probe/body").contentType(MediaType.APPLICATION_JSON).content("{\"name\":"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"))
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.detail").value(Matchers.not(Matchers.containsString("Jackson"))));
    }

    @Test
    void aMissingBodyIsMalformedRequest() throws Exception {
        mvc.perform(post("/probe/body").contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
    }

    @Test
    void bodyValidationKeepsFieldErrors() throws Exception {
        mvc.perform(post("/probe/body").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\" \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.name").exists());
    }

    @Test
    void aWrongEnumOrUuidIsAValidationError() throws Exception {
        mvc.perform(get("/probe/list").param("scope", "XYZ"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.scope").exists());
        mvc.perform(get("/probe/item/not-a-uuid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.id").exists());
    }

    @Test
    void aMissingParameterIsAValidationError() throws Exception {
        mvc.perform(get("/probe/list"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.scope").exists());
    }

    @Test
    void aWrongMethodIs405WithAllow() throws Exception {
        mvc.perform(put("/probe/list"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(header().string("Allow", Matchers.containsString("GET")))
                .andExpect(jsonPath("$.code").value("METHOD_NOT_ALLOWED"));
    }

    @Test
    void aWrongMediaTypeIs415() throws Exception {
        mvc.perform(post("/probe/body").contentType(MediaType.TEXT_PLAIN).content("x"))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"));
    }

    @Test
    void anUnexpectedConstraintViolationIs409WithoutSql() throws Exception {
        mvc.perform(get("/probe/conflict"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"))
                .andExpect(jsonPath("$.detail").value(Matchers.not(Matchers.containsString("secret_idx"))));
    }

    @Test
    void anythingElseIs500WithoutDetails() throws Exception {
        mvc.perform(get("/probe/boom"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"))
                .andExpect(jsonPath("$.detail").value(Matchers.not(Matchers.containsString("internal detail"))));
    }

    @Test
    void aSwitchedOffFeatureIs503WithItsCode() throws Exception {
        mvc.perform(get("/probe/off"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("MAIL_DISABLED"));
    }
}
