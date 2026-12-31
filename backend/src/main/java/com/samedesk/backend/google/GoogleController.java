package com.samedesk.backend.google;

import com.samedesk.backend.auth.AuthResponse;
import com.samedesk.backend.user.UserResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** "Sign in with Google" endpoints. Contract: contracts/openapi.yaml, tags "auth" and "users". No business logic here. */
@RestController
@RequestMapping("/api/v1")
public class GoogleController {

    private final GoogleSignInService google;

    public GoogleController(GoogleSignInService google) {
        this.google = google;
    }

    /** Public: is the feature set up here? The site shows the Google button only when enabled. */
    @GetMapping("/auth/google")
    public GoogleStatusResponse status() {
        return new GoogleStatusResponse(google.enabled());
    }

    /** Public: starts a sign-in or sign-up. 503 GOOGLE_NOT_CONFIGURED. */
    @PostMapping("/auth/google/start")
    public GoogleStartResponse startLogin() {
        return google.startLogin();
    }

    /** Public: finishes a sign-in with what Google sent back. */
    @PostMapping("/auth/google/login")
    public AuthResponse login(@Valid @RequestBody GoogleCallbackRequest request) {
        return google.login(request.code(), request.state(), request.source());
    }

    /** Signed in: starts a LINK or a REAUTH. */
    @PostMapping("/users/me/google/start")
    public GoogleStartResponse startForUser(@AuthenticationPrincipal Jwt jwt,
                                            @Valid @RequestBody GoogleUserStartRequest request) {
        return google.startForUser(me(jwt), request.purpose(), request.currentPassword());
    }

    /** Signed in: finishes a LINK. */
    @PostMapping("/users/me/google")
    public UserResponse link(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody GoogleCallbackRequest request) {
        return google.link(me(jwt), request.code(), request.state());
    }

    /** Signed in: finishes a REAUTH; the token stands in for the password once. */
    @PostMapping("/users/me/google/reauth")
    public GoogleReauthResponse reauth(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody GoogleCallbackRequest request) {
        return google.reauth(me(jwt), request.code(), request.state());
    }

    /** Signed in: removes the Google link (only with a password set, which must be given). */
    @DeleteMapping("/users/me/google")
    public UserResponse unlink(@AuthenticationPrincipal Jwt jwt,
                               @Valid @RequestBody(required = false) GoogleUnlinkRequest request) {
        return google.unlink(me(jwt), request == null ? null : request.currentPassword());
    }

    private static UUID me(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
