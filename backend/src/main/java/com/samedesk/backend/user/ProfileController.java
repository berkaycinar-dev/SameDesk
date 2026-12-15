package com.samedesk.backend.user;

import jakarta.validation.constraints.Pattern;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Profiles (Y8). Contract: contracts/openapi.yaml, tag "users". No business logic here. */
@RestController
@RequestMapping("/api/v1/users")
public class ProfileController {

    private final ProfileService profiles;

    public ProfileController(ProfileService profiles) {
        this.profiles = profiles;
    }

    @GetMapping("/me/profile")
    public ProfileResponse mine(@AuthenticationPrincipal Jwt jwt) {
        return profiles.mine(UUID.fromString(jwt.getSubject()));
    }

    /** Changes only the fields sent (null / left out keeps the saved value). */
    @PutMapping("/me/profile")
    public ProfileResponse update(@AuthenticationPrincipal Jwt jwt, @RequestBody UpdateProfileRequest request) {
        return profiles.update(UUID.fromString(jwt.getSubject()), request);
    }

    /** Someone's profile, if its visibility lets the caller see it. Case of the name is ignored. */
    @GetMapping("/{username}")
    public PublicProfileResponse view(@AuthenticationPrincipal Jwt jwt,
                                      @PathVariable @Pattern(regexp = UsernameRules.STORED_PATTERN) String username) {
        return profiles.view(UUID.fromString(jwt.getSubject()), username);
    }
}
