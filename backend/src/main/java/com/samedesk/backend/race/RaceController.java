package com.samedesk.backend.race;

import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** Race endpoint. Contract: contracts/openapi.yaml, tag "rooms". No business logic here. */
@RestController
public class RaceController {

    private final RaceService raceService;

    public RaceController(RaceService raceService) {
        this.raceService = raceService;
    }

    @GetMapping("/api/v1/rooms/{roomId}/race")
    public RaceResponse standings(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        return raceService.standings(UUID.fromString(jwt.getSubject()), roomId);
    }
}
