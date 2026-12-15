package com.samedesk.backend.stats;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Focus outside a room (Y10). Contract: contracts/openapi.yaml, tag "users". No business logic here. */
@RestController
@RequestMapping("/api/v1/focus")
public class SoloFocusController {

    private final SoloFocusService service;

    public SoloFocusController(SoloFocusService service) {
        this.service = service;
    }

    @PostMapping("/solo")
    public SoloFocusResponse solo(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SoloFocusRequest request) {
        return service.record(UUID.fromString(jwt.getSubject()), request);
    }
}
