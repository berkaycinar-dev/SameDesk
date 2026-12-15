package com.samedesk.backend.timer;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** A room's shared timer. Contract: contracts/openapi.yaml, tag "timer". No business logic here. */
@RestController
@RequestMapping("/api/v1/rooms/{roomId}/timer")
public class RoomTimerController {

    private final RoomTimerService service;

    public RoomTimerController(RoomTimerService service) {
        this.service = service;
    }

    @GetMapping
    public TimerStateResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        return service.get(userId(jwt), roomId);
    }

    @PostMapping("/commands")
    public TimerStateResponse command(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId,
                                      @Valid @RequestBody TimerCommandRequest request) {
        return service.execute(userId(jwt), roomId, request);
    }

    private static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
