package com.samedesk.backend.account;

import com.samedesk.backend.auth.AuthResponse;
import jakarta.validation.Valid;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Account life cycle endpoints. Contract: contracts/openapi.yaml, tags "auth" (signed-out flows from e-mail links)
 * and "users" (the signed-in user's account). No business logic here.
 */
@RestController
@RequestMapping("/api/v1")
public class AccountController {

    private final PasswordService passwords;
    private final EmailVerificationService verification;
    private final EmailChangeService emailChange;
    private final AccountDeletionService deletion;
    private final AccountExportService export;
    private final Clock clock;

    public AccountController(PasswordService passwords, EmailVerificationService verification,
                             EmailChangeService emailChange, AccountDeletionService deletion,
                             AccountExportService export, Clock clock) {
        this.passwords = passwords;
        this.verification = verification;
        this.emailChange = emailChange;
        this.deletion = deletion;
        this.export = export;
        this.clock = clock;
    }

    @PostMapping("/auth/password/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        passwords.forgot(request.email());
    }

    @PostMapping("/auth/password/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        passwords.reset(request.token(), request.newPassword());
    }

    @PutMapping("/users/me/password")
    public AuthResponse changePassword(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChangePasswordRequest request) {
        return passwords.change(UUID.fromString(jwt.getSubject()), request.currentPassword(), request.reauthToken(),
                request.newPassword());
    }

    @PostMapping("/auth/email/verify")
    public VerifyEmailResponse verifyEmail(@Valid @RequestBody VerifyEmailRequest request) {
        return verification.verify(request.token());
    }

    @PostMapping("/users/me/email/verification")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void resendVerification(@AuthenticationPrincipal Jwt jwt) {
        verification.resend(UUID.fromString(jwt.getSubject()));
    }

    @PostMapping("/users/me/email")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void changeEmail(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChangeEmailRequest request) {
        emailChange.request(UUID.fromString(jwt.getSubject()), request.newEmail(), request.currentPassword(),
                request.reauthToken());
    }

    @PostMapping("/users/me/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteAccount(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody DeleteAccountRequest request) {
        deletion.delete(UUID.fromString(jwt.getSubject()), request.password(), request.reauthToken());
    }

    /** Everything kept about the caller, as a JSON file download (KVKK). */
    @GetMapping("/users/me/export")
    public ResponseEntity<Map<String, Object>> exportData(@AuthenticationPrincipal Jwt jwt) {
        String file = "samedesk-verilerim-" + LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC) + ".json";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .contentType(MediaType.APPLICATION_JSON)
                .body(export.export(UUID.fromString(jwt.getSubject())));
    }
}
