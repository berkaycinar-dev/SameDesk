package com.samedesk.backend.stats;

import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Focus history and goals of the signed-in user. Contract: contracts/openapi.yaml, tag "users". */
@RestController
@RequestMapping("/api/v1/users/me")
public class StatsController {

    private final FocusStatsService stats;
    private final GoalService goals;

    public StatsController(FocusStatsService stats, GoalService goals) {
        this.stats = stats;
        this.goals = goals;
    }

    @GetMapping("/stats")
    public StatsResponse stats(@AuthenticationPrincipal Jwt jwt,
                               @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
                               LocalDate from,
                               @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
                               LocalDate to) {
        return stats.stats(UUID.fromString(jwt.getSubject()), from, to);
    }

    @GetMapping("/goals")
    public GoalsResponse goals(@AuthenticationPrincipal Jwt jwt) {
        return goals.get(UUID.fromString(jwt.getSubject()));
    }

    @PutMapping("/goals")
    public GoalsResponse replaceGoals(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody UpdateGoalsRequest request) {
        return goals.replace(UUID.fromString(jwt.getSubject()), request);
    }
}
