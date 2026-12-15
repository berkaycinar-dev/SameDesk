package com.samedesk.backend.account;

import com.samedesk.backend.auth.AuthResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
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

    public AccountController(PasswordService passwords, EmailVerificationService verification,
                             EmailChangeService emailChange, AccountDeletionService deletion) {
        this.passwords = passwords;
        this.verification = verification;
        this.emailChange = emailChange;
        this.deletion = deletion;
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
        return passwords.change(UUID.fromString(jwt.getSubject()), request.currentPassword(), request.newPassword());
    }

    @PostMapping("/auth/email/verify")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void verifyEmail(@Valid @RequestBody VerifyEmailRequest request) {
        verification.verify(request.token());
    }

    @PostMapping("/users/me/email/verification")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void resendVerification(@AuthenticationPrincipal Jwt jwt) {
        verification.resend(UUID.fromString(jwt.getSubject()));
    }

    @PostMapping("/users/me/email")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void changeEmail(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChangeEmailRequest request) {
        emailChange.request(UUID.fromString(jwt.getSubject()), request.newEmail(), request.currentPassword());
    }

    @PostMapping("/users/me/delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteAccount(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody DeleteAccountRequest request) {
        deletion.delete(UUID.fromString(jwt.getSubject()), request.password());
    }
}
