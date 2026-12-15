package com.samedesk.backend.auth;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.common.observability.SecurityMetrics;
import com.samedesk.backend.common.ratelimit.LoginAttemptLimiter;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRegisteredEvent;
import com.samedesk.backend.user.UserRepository;
import com.samedesk.backend.user.UserResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Locale;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Business rules for register, login, refresh, logout and "who am I". */
@Service
public class AuthService {

    /** BCrypt only looks at the first 72 bytes, so longer passwords are refused instead of cut. */
    static final int MAX_PASSWORD_BYTES = 72;

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokens;
    private final Clock clock;
    private final LoginAttemptLimiter loginLimiter;
    private final ApplicationEventPublisher events;
    private final SecurityMetrics metrics;
    /** Hash of a throw-away password. Login compares against it when the email is unknown, so timing stays similar. */
    private final String dummyHash;

    public AuthService(UserRepository users, PasswordEncoder passwordEncoder, TokenService tokens, Clock clock,
            LoginAttemptLimiter loginLimiter, ApplicationEventPublisher events, SecurityMetrics metrics) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.tokens = tokens;
        this.clock = clock;
        this.loginLimiter = loginLimiter;
        this.events = events;
        this.metrics = metrics;
        this.dummyHash = passwordEncoder.encode("not-a-real-password");
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        requirePasswordFits(request.password());
        String email = normalizeEmail(request.email());
        String username = request.username();

        if (users.existsByEmail(email)) {
            throw new BusinessRuleException("EMAIL_TAKEN", "This email is already registered.");
        }
        if (User.isReservedUsername(username) || users.existsByUsernameIgnoreCase(username)) {
            throw new BusinessRuleException("USERNAME_TAKEN", "This username is already taken.");
        }

        User user;
        try {
            // saveAndFlush: a race with another request shows up here as a unique violation.
            user = users.saveAndFlush(new User(email, username, passwordEncoder.encode(request.password()), clock.instant()));
        } catch (DataIntegrityViolationException e) {
            boolean emailClash = String.valueOf(e.getMostSpecificCause().getMessage()).contains("users_email_key");
            throw emailClash
                    ? new BusinessRuleException("EMAIL_TAKEN", "This email is already registered.")
                    : new BusinessRuleException("USERNAME_TAKEN", "This username is already taken.");
        }
        // The account package mails the verification link (after the commit).
        events.publishEvent(new UserRegisteredEvent(user.getId()));
        return issueTokens(user);
    }

    @Transactional
    public AuthResponse login(LoginRequest request) {
        String email = normalizeEmail(request.email());
        // Per-email limit, independent of the IP. Checked before the lookup, so a registered and an
        // unknown email both get the same 429 after the same number of attempts.
        loginLimiter.check(email);
        User user = users.findByEmail(email).orElse(null);
        String hash = user != null ? user.getPasswordHash() : dummyHash;
        boolean matches = passwordEncoder.matches(request.password(), hash);
        if (user == null || !matches) {
            metrics.loginFailed();
            // Same answer for "no such email" and "wrong password": do not leak which emails exist.
            throw new UnauthorizedException("INVALID_CREDENTIALS", "Email or password is wrong.");
        }
        return issueTokens(user);
    }

    /**
     * Swaps a valid refresh token for a new pair. The old refresh token cannot be used again.
     * noRollbackFor: when a used token is replayed, TokenService revokes all tokens of the user and then throws
     * 401; this outer transaction must not roll that revoke back.
     */
    @Transactional(noRollbackFor = UnauthorizedException.class)
    public AuthResponse refresh(RefreshRequest request) {
        TokenService.RefreshGrant grant = tokens.consumeRefreshToken(request.refreshToken());
        User user = users.findById(grant.userId())
                .orElseThrow(() -> new UnauthorizedException(TokenService.REFRESH_INVALID, "Refresh token is invalid."));
        // The same device goes on; a token from before V21 starts its session now.
        return grant.sessionId() != null ? pair(user, grant.sessionId()) : issueTokens(user);
    }

    @Transactional
    public void logout(RefreshRequest request) {
        tokens.revokeRefreshToken(request.refreshToken());
    }

    /** "Sign out everywhere": every refresh token, access token and STOMP connection of the user ends. */
    @Transactional
    public void logoutEverywhere(UUID userId) {
        tokens.signOutEverywhere(userId);
    }

    @Transactional(readOnly = true)
    public UserResponse me(UUID userId) {
        return users.findById(userId)
                .map(UserResponse::from)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
    }

    /** 409 PASSWORD_TOO_LONG above 72 bytes (BCrypt would silently ignore the rest). */
    public static void requirePasswordFits(String password) {
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new BusinessRuleException("PASSWORD_TOO_LONG", "Password must be at most 72 bytes.");
        }
    }

    /** A new token pair for the user (a new signed-in device), e.g. after the password changed. */
    public AuthResponse tokensFor(User user) {
        return issueTokens(user);
    }

    /** A new sign-in: a new session (device, labelled from the request's User-Agent) and its first token pair. */
    private AuthResponse issueTokens(User user) {
        return pair(user, tokens.startSession(user.getId(), DeviceLabels.fromCurrentRequest()));
    }

    private AuthResponse pair(User user, UUID sessionId) {
        String access = tokens.createAccessToken(user.getId(), user.getUsername(), user.getTokenVersion(), sessionId);
        String refresh = tokens.issueRefreshToken(user.getId(), sessionId);
        return AuthResponse.bearer(UserResponse.from(user), access, refresh, tokens.accessTtlSeconds());
    }

    public static String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
