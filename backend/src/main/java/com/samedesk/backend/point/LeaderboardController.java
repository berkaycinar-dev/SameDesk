package com.samedesk.backend.point;

import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Site-wide leaderboard. Contract: contracts/openapi.yaml, tag "points". No business logic here. */
@RestController
public class LeaderboardController {

    private final LeaderboardService leaderboard;

    public LeaderboardController(LeaderboardService leaderboard) {
        this.leaderboard = leaderboard;
    }

    @GetMapping("/api/v1/leaderboard")
    public LeaderboardResponse leaderboard(@AuthenticationPrincipal Jwt jwt,
                                           @RequestParam(defaultValue = "week") String period,
                                           @RequestParam(defaultValue = "0") int page,
                                           @RequestParam(defaultValue = "" + LeaderboardService.DEFAULT_PAGE_SIZE)
                                           int size) {
        return leaderboard.leaderboard(UUID.fromString(jwt.getSubject()), period, page, size);
    }
}
