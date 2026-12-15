package com.samedesk.backend.user;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/** Profile endpoints. Contract: contracts/openapi.yaml, tag "users". No business logic here. */
@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final UserService userService;
    private final PreferencesService preferences;

    public UserController(UserService userService, PreferencesService preferences) {
        this.userService = userService;
        this.preferences = preferences;
    }

    /** The saved preferences document, {@code {}} while nothing was saved. */
    @GetMapping("/me/preferences")
    public PreferencesResponse preferences(@AuthenticationPrincipal Jwt jwt) {
        return preferences.get(UUID.fromString(jwt.getSubject()));
    }

    /** Replaces the whole preferences document (a JSON object, 16 KB, 8 levels). */
    @PutMapping("/me/preferences")
    public PreferencesResponse replacePreferences(@AuthenticationPrincipal Jwt jwt, @RequestBody JsonNode document) {
        return preferences.replace(UUID.fromString(jwt.getSubject()), document);
    }

    @PutMapping("/me/avatar")
    public UserResponse changeAvatar(@AuthenticationPrincipal Jwt jwt, @RequestBody Map<String, Object> avatar) {
        return userService.changeAvatar(UUID.fromString(jwt.getSubject()), avatar);
    }

    @PutMapping("/me/username")
    public UserResponse changeUsername(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChangeUsernameRequest request) {
        return userService.changeUsername(UUID.fromString(jwt.getSubject()), request.username());
    }

    /** Public (sign-up form): is this user name still free? */
    @GetMapping("/username-availability")
    public UsernameAvailabilityResponse usernameAvailability(
            @RequestParam @Pattern(regexp = UsernameRules.INPUT_PATTERN, message = UsernameRules.MESSAGE)
            String username) {
        return userService.usernameAvailable(UsernameRules.normalize(username));
    }
}
