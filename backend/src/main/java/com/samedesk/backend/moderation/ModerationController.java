package com.samedesk.backend.moderation;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Blocking and reporting people. Contract: contracts/openapi.yaml, tag "users". No business logic here. */
@RestController
@RequestMapping("/api/v1/users")
public class ModerationController {

    private final UserBlockService blocks;
    private final UserReportService reports;

    public ModerationController(UserBlockService blocks, UserReportService reports) {
        this.blocks = blocks;
        this.reports = reports;
    }

    @GetMapping("/me/blocks")
    public List<BlockedUserResponse> blocks(@AuthenticationPrincipal Jwt jwt) {
        return blocks.list(UUID.fromString(jwt.getSubject()));
    }

    @PutMapping("/me/blocks/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void block(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID userId) {
        blocks.block(UUID.fromString(jwt.getSubject()), userId);
    }

    @DeleteMapping("/me/blocks/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unblock(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID userId) {
        blocks.unblock(UUID.fromString(jwt.getSubject()), userId);
    }

    @PostMapping("/{userId}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    public ReportUserResponse report(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID userId,
                                     @Valid @RequestBody ReportUserRequest request) {
        return reports.report(UUID.fromString(jwt.getSubject()), userId, request);
    }
}
