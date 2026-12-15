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

/** Profile endpoints. Contract: contracts/openapi.yaml, tag "users". No business logic here. */
@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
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
            @RequestParam @Pattern(regexp = UserService.USERNAME_PATTERN, message = "must be 3-30 letters, digits or underscore")
            String username) {
        return userService.usernameAvailable(username);
    }
}
