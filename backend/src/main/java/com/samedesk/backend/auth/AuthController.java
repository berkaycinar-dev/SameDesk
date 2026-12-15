package com.samedesk.backend.auth;

import com.samedesk.backend.user.UserResponse;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Auth endpoints. Contract: contracts/openapi.yaml, tag "auth". No business logic here. */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final AuthSessionService sessions;

    public AuthController(AuthService authService, AuthSessionService sessions) {
        this.authService = authService;
        this.sessions = sessions;
    }

    /** 201 with tokens; with private registration on (R17) 202 "check your e-mail" for every address, no tokens. */
    @PostMapping("/register")
    public ResponseEntity<?> register(@Valid @RequestBody RegisterRequest request) {
        if (authService.privateRegistration()) {
            authService.registerPrivately(request);
            return ResponseEntity.accepted().body(RegisterAcceptedResponse.CHECK_EMAIL);
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(authService.register(request));
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    @PostMapping("/refresh")
    public AuthResponse refresh(@Valid @RequestBody RefreshRequest request) {
        return authService.refresh(request);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Valid @RequestBody RefreshRequest request) {
        authService.logout(request);
    }

    /** Signs the caller out on every device (needs the access token, unlike logout). */
    @PostMapping("/logout-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logoutEverywhere(@AuthenticationPrincipal Jwt jwt) {
        authService.logoutEverywhere(UUID.fromString(jwt.getSubject()));
    }

    /** The caller's signed-in devices, most recently used first; {@code current} marks this one. */
    @GetMapping("/sessions")
    public List<SessionResponse> sessions(@AuthenticationPrincipal Jwt jwt) {
        return sessions.list(UUID.fromString(jwt.getSubject()), JwtConfig.sessionId(jwt));
    }

    /** Signs one device out (refresh token, access token and STOMP connection end). 404 AUTH_SESSION_NOT_FOUND. */
    @DeleteMapping("/sessions/{sessionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeSession(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID sessionId) {
        sessions.revoke(UUID.fromString(jwt.getSubject()), sessionId);
    }

    /** Signs every other device out; this one stays signed in. */
    @PostMapping("/sessions/revoke-others")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeOtherSessions(@AuthenticationPrincipal Jwt jwt) {
        sessions.revokeOthers(UUID.fromString(jwt.getSubject()), JwtConfig.sessionId(jwt));
    }

    @GetMapping("/me")
    public UserResponse me(@AuthenticationPrincipal Jwt jwt) {
        return authService.me(UUID.fromString(jwt.getSubject()));
    }
}
