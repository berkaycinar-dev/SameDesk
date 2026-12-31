package com.samedesk.backend.google;

import com.samedesk.backend.account.AccountTokenPurpose;
import com.samedesk.backend.account.AccountTokenService;
import com.samedesk.backend.account.PasswordService;
import com.samedesk.backend.auth.AuthResponse;
import com.samedesk.backend.auth.AuthService;
import com.samedesk.backend.auth.SignupSource;
import com.samedesk.backend.auth.SignupSources;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UsernameRules;
import com.samedesk.backend.user.UserRepository;
import com.samedesk.backend.user.UserResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.UriUtils;

/**
 * "Sign in with Google" (OpenID Connect, authorization code flow with PKCE).
 * <ol>
 *   <li>Start: a random state, PKCE verifier (S256 challenge in the URL) and nonce; stored on the server
 *       ({@link GoogleAuthRequests}), the browser gets Google's URL and the state.</li>
 *   <li>Google sends the browser back to the site's return page with code and state; the site checks the state
 *       against the one it kept in the tab and posts both here.</li>
 *   <li>The state is used up (once, 10 minutes, the same purpose and user), the code swapped for the id_token
 *       with the verifier, the id_token checked ({@link GoogleIdTokenVerifier}, nonce included).</li>
 * </ol>
 * Accounts: a sign-in finds the account by the linked Google id (sub). When none is linked and another account has
 * the address, that account is linked and signed in only if it is safe: its e-mail is verified here, the address is
 * {@code @gmail.com} (Google is the authority for it), the account is not deleted and has no other Google account.
 * Otherwise the answer is 409 GOOGLE_EMAIL_IN_USE and nothing changes (sign in with the password and link Google in
 * the settings). Apart from that, a Google account is linked to an existing account only by its signed-in owner's
 * explicit request (LINK; with the password when the account has one). A new account has no password; it proves
 * itself with Google (REAUTH) where others give their password, and may set a password later.
 * Sessions and tokens are the usual ones (AuthService); network calls to Google never hold a database transaction.
 */
@Service
public class GoogleSignInService {

    private static final Logger log = LoggerFactory.getLogger(GoogleSignInService.class);
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    /** Room for "_" and four digits inside {@link UsernameRules#MAX}. */
    private static final int USERNAME_BASE_MAX = UsernameRules.MAX - 5;
    private static final int LOGIN_ATTEMPTS = 3;
    /** Asks Google to put auth_time into the id_token of a re-authentication (OIDC "claims" request parameter). */
    static final String AUTH_TIME_CLAIMS = "{\"id_token\":{\"auth_time\":{\"essential\":true}}}";

    private final GoogleProperties properties;
    private final GoogleAuthRequests requests;
    private final GoogleOidcClient client;
    private final GoogleIdTokenVerifier verifier;
    private final UserRepository users;
    private final AuthService auth;
    private final SignupSources sources;
    private final PasswordService passwords;
    private final AccountTokenService links;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public GoogleSignInService(GoogleProperties properties, GoogleAuthRequests requests, GoogleOidcClient client,
                               GoogleIdTokenVerifier verifier, UserRepository users, AuthService auth,
                               SignupSources sources, PasswordService passwords, AccountTokenService links, TransactionTemplate tx,
                               Clock clock) {
        this.properties = properties;
        this.requests = requests;
        this.client = client;
        this.verifier = verifier;
        this.users = users;
        this.auth = auth;
        this.sources = sources;
        this.passwords = passwords;
        this.links = links;
        this.tx = tx;
        this.clock = clock;
    }

    public boolean enabled() {
        return properties.configured();
    }

    /** Signed out: starts a sign-in (or sign-up). 503 GOOGLE_NOT_CONFIGURED when the server has no client. */
    public GoogleStartResponse startLogin() {
        return start(GooglePurpose.LOGIN, null, null);
    }

    /**
     * Signed in: starts a LINK (409 GOOGLE_ALREADY_LINKED when the account has one; an account with a password must
     * give it, 409 WRONG_PASSWORD / 429 like login) or a REAUTH (409 GOOGLE_NOT_LINKED without a linked account).
     */
    public GoogleStartResponse startForUser(UUID userId, GooglePurpose purpose, String currentPassword) {
        if (purpose == GooglePurpose.LOGIN) {
            throw GoogleErrors.stateInvalid();
        }
        requireConfigured();
        User user = tx.execute(s -> {
            User u = load(userId);
            if (purpose == GooglePurpose.LINK) {
                if (u.isGoogleLinked()) {
                    throw GoogleErrors.conflict(GoogleErrors.ALREADY_LINKED, "A Google account is already linked.");
                }
                if (u.hasPassword()) {
                    passwords.requirePassword(u, currentPassword);
                }
            } else if (!u.isGoogleLinked()) {
                throw GoogleErrors.conflict(GoogleErrors.NOT_LINKED, "No Google account is linked.");
            }
            return u;
        });
        return start(purpose, user.getId(), purpose == GooglePurpose.REAUTH ? user.getGoogleEmail() : null);
    }

    /**
     * Finishes a signed-out sign-in: the account linked to this Google account signs in; with none, the account that
     * has the address is linked and signed in when {@link #autoLink} allows it (else 409 GOOGLE_EMAIL_IN_USE, nothing
     * is linked); with no such account, a new one is opened (no password, address verified). A new device session and
     * token pair as with a password sign-in. The source is kept only for a new account.
     */
    public AuthResponse login(String code, String state, SignupSource source) {
        GoogleAuthRequests.Pending pending = take(state, GooglePurpose.LOGIN, null);
        GoogleIdentity identity = identify(code, pending);
        // A parallel request can win the insert or the link (same Google account, or a user name this one also
        // picked). Each retry reads everything again: the winner's account is found, or the next free name is chosen.
        for (int attempt = 1; ; attempt++) {
            try {
                return tx.execute(s -> {
                    User existing = users.findByGoogleSub(identity.sub()).orElse(null);
                    if (existing != null) {
                        if (existing.getDeletedAt() != null) {
                            throw GoogleErrors.failed();
                        }
                        // the Google address may have changed since linking; the SameDesk e-mail stays as it is
                        if (!identity.email().equals(existing.getGoogleEmail())) {
                            existing.linkGoogle(identity.sub(), identity.email());
                        }
                        log.info("google sign-in user={}", existing.getId());
                        return auth.tokensFor(existing);
                    }
                    UUID ownerId = users.findIdByEmail(identity.email()).orElse(null);
                    if (ownerId != null) {
                        return auth.tokensFor(autoLink(ownerId, identity));
                    }
                    User created = users.saveAndFlush(User.fromGoogle(identity.email(),
                            freeUsername(identity.email()), identity.sub(), identity.email(), clock.instant()));
                    sources.store(created.getId(), source);
                    log.info("google sign-up user={}", created.getId());
                    return auth.tokensFor(created);
                });
            } catch (DataIntegrityViolationException e) {
                if (attempt >= LOGIN_ATTEMPTS) {
                    throw GoogleErrors.failed();
                }
                log.info("google sign-in lost a write race, retrying attempt={}", attempt);
            }
        }
    }

    /**
     * Links the Google account to the account that has its address, inside the caller's transaction. The row is
     * locked first and read only then, so a parallel e-mail change, deletion or link is seen. 409
     * GOOGLE_EMAIL_IN_USE, with nothing changed, unless all hold: the account's e-mail is still this address and
     * verified, the address is {@code @gmail.com}, the account is not deleted and has no other Google account.
     * Password, other sessions and data stay as they are.
     */
    private User autoLink(UUID ownerId, GoogleIdentity identity) {
        users.lockById(ownerId);
        User owner = users.findById(ownerId).orElse(null);
        boolean safe = owner != null
                && owner.getDeletedAt() == null
                && identity.email().equals(owner.getEmail())
                && owner.isEmailVerified()
                && isGmail(identity.email())
                && (!owner.isGoogleLinked() || identity.sub().equals(owner.getGoogleSub()));
        if (!safe) {
            throw GoogleErrors.conflict(GoogleErrors.EMAIL_IN_USE,
                    "An account with this e-mail exists. Sign in with its password, then link Google.");
        }
        // already linked to this very Google account: a parallel sign-in did it while we waited for the lock
        if (!owner.isGoogleLinked()) {
            owner.linkGoogle(identity.sub(), identity.email());
            users.flush();
            log.info("google auto-linked user={}", owner.getId());
        }
        return owner;
    }

    /** The whole domain is gmail.com; look-alikes (gmail.com.evil.com) and googlemail.com do not count. */
    private static boolean isGmail(String email) {
        return "gmail.com".equals(email.substring(email.lastIndexOf('@') + 1).toLowerCase(Locale.ROOT));
    }

    /** Finishes a LINK of the signed-in user. 409 GOOGLE_ACCOUNT_IN_USE when another account has this Google account. */
    public UserResponse link(UUID userId, String code, String state) {
        GoogleAuthRequests.Pending pending = take(state, GooglePurpose.LINK, userId);
        GoogleIdentity identity = identify(code, pending);
        try {
            return tx.execute(s -> {
                User user = load(userId);
                if (user.isGoogleLinked()) {
                    throw GoogleErrors.conflict(GoogleErrors.ALREADY_LINKED, "A Google account is already linked.");
                }
                if (users.existsByGoogleSub(identity.sub())) {
                    throw GoogleErrors.conflict(GoogleErrors.ACCOUNT_IN_USE,
                            "This Google account is linked to another SameDesk account.");
                }
                user.linkGoogle(identity.sub(), identity.email());
                // Google vouched for this address; when it is the account's own, it counts as verified too.
                if (identity.email().equals(user.getEmail())) {
                    user.markEmailVerified(clock.instant());
                }
                users.flush();
                log.info("google linked user={}", user.getId());
                return UserResponse.from(user);
            });
        } catch (DataIntegrityViolationException e) {
            throw GoogleErrors.conflict(GoogleErrors.ACCOUNT_IN_USE,
                    "This Google account is linked to another SameDesk account.");
        }
    }

    /**
     * Finishes a REAUTH: the same Google account as the linked one (else 409 GOOGLE_ACCOUNT_MISMATCH) gives a
     * one-time token that stands in for the password for a few minutes. With {@code reauth-max-age-minutes} set,
     * the Google sign-in itself must be that recent (409 GOOGLE_REAUTH_STALE): an open Google session in the
     * browser is otherwise one click away from deleting the account or changing its password (rapor 2, 1.6).
     */
    public GoogleReauthResponse reauth(UUID userId, String code, String state) {
        GoogleAuthRequests.Pending pending = take(state, GooglePurpose.REAUTH, userId);
        GoogleIdentity identity = identify(code, pending);
        requireRecentSignIn(userId, identity);
        Duration ttl = Duration.ofMinutes(properties.reauthTtlMinutes());
        String token = tx.execute(s -> {
            User user = load(userId);
            if (!identity.sub().equals(user.getGoogleSub())) {
                throw GoogleErrors.conflict(GoogleErrors.ACCOUNT_MISMATCH,
                        "This is not the Google account linked to your account.");
            }
            return links.issue(user.getId(), AccountTokenPurpose.GOOGLE_REAUTH, user.getEmail(), ttl);
        });
        return new GoogleReauthResponse(token, ttl.toSeconds());
    }

    /**
     * Removes the link. 409 PASSWORD_REQUIRED when the account has no password (it could not sign in any more), 409
     * WRONG_PASSWORD / 429 like login when the current password is not given right: a stolen access token alone must
     * not be able to take away the owner's second way in (rapor 2, 1.3).
     */
    public UserResponse unlink(UUID userId, String currentPassword) {
        return tx.execute(s -> {
            User user = load(userId);
            if (!user.isGoogleLinked()) {
                throw GoogleErrors.conflict(GoogleErrors.NOT_LINKED, "No Google account is linked.");
            }
            if (!user.hasPassword()) {
                throw GoogleErrors.conflict(GoogleErrors.PASSWORD_REQUIRED,
                        "Set a password first; without it the account could not sign in.");
            }
            passwords.requirePassword(user, currentPassword);
            user.unlinkGoogle();
            log.info("google unlinked user={}", user.getId());
            return UserResponse.from(user);
        });
    }

    private void requireRecentSignIn(UUID userId, GoogleIdentity identity) {
        Instant now = clock.instant();
        Long ageSeconds = identity.authTime() == null ? null : Duration.between(identity.authTime(), now).toSeconds();
        log.info("google reauth user={} authAgeSeconds={}", userId, ageSeconds);
        int maxAge = properties.reauthMaxAgeMinutes();
        if (maxAge > 0 && (ageSeconds == null || ageSeconds > Duration.ofMinutes(maxAge).toSeconds())) {
            throw GoogleErrors.conflict(GoogleErrors.REAUTH_STALE,
                    "Sign out of Google and sign in again, then confirm once more.");
        }
    }

    private GoogleStartResponse start(GooglePurpose purpose, UUID userId, String loginHint) {
        requireConfigured();
        String state = randomToken(32);
        String verifierValue = randomToken(48);
        String nonce = randomToken(24);
        Instant now = clock.instant();
        requests.save(state, new GoogleAuthRequests.Pending(purpose, userId, verifierValue, nonce,
                now.plus(Duration.ofMinutes(properties.requestTtlMinutes()))), now);
        // Every value fully percent-encoded ("+" in an address must not turn into a space).
        UriComponentsBuilder url = UriComponentsBuilder.fromUriString(properties.authorizationUri())
                .queryParam("client_id", enc(properties.clientId()))
                .queryParam("redirect_uri", enc(properties.redirectUri()))
                .queryParam("response_type", "code")
                .queryParam("scope", enc("openid email"))
                .queryParam("state", enc(state))
                .queryParam("nonce", enc(nonce))
                .queryParam("code_challenge", enc(challenge(verifierValue)))
                .queryParam("code_challenge_method", "S256")
                .queryParam("prompt", "select_account");
        if (loginHint != null && !loginHint.isBlank()) {
            url.queryParam("login_hint", enc(loginHint));
        }
        if (purpose == GooglePurpose.REAUTH) {
            url.queryParam("claims", enc(AUTH_TIME_CLAIMS));
        }
        return new GoogleStartResponse(url.build(true).toUriString(), state);
    }

    /** Uses the state up; 409 GOOGLE_STATE_INVALID when unknown, used, run out, of another purpose or user. */
    private GoogleAuthRequests.Pending take(String state, GooglePurpose purpose, UUID userId) {
        requireConfigured();
        GoogleAuthRequests.Pending pending = requests.take(state).orElseThrow(GoogleErrors::stateInvalid);
        boolean ok = pending.purpose() == purpose
                && (userId == null ? pending.userId() == null : userId.equals(pending.userId()))
                && pending.expiresAt().isAfter(clock.instant());
        if (!ok) {
            throw GoogleErrors.stateInvalid();
        }
        return pending;
    }

    private GoogleIdentity identify(String code, GoogleAuthRequests.Pending pending) {
        return verifier.verify(client.exchange(code, pending.codeVerifier()), pending.nonce());
    }

    private void requireConfigured() {
        if (!properties.configured()) {
            throw GoogleErrors.notConfigured();
        }
    }

    private User load(UUID userId) {
        return users.findById(userId)
                .filter(u -> u.getDeletedAt() == null)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
    }

    /**
     * A free user name from the address's local part (the 3-20 a-z, 0-9, _ rule), with a number when taken. The
     * person can change it in the settings.
     */
    String freeUsername(String email) {
        String base = email.substring(0, Math.max(0, email.indexOf('@'))).toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9_]+", "_").replaceAll("_+", "_").replaceAll("^_|_$", "");
        if (base.length() > USERNAME_BASE_MAX) {
            base = base.substring(0, USERNAME_BASE_MAX).replaceAll("_$", "");
        }
        if (base.length() < UsernameRules.MIN || User.isReservedUsername(base)) {
            base = "user";
        }
        if (!users.existsByUsernameIgnoreCase(base)) {
            return base;
        }
        for (int i = 0; i < 20; i++) {
            String candidate = base + "_" + (1000 + random.nextInt(9000));
            if (!users.existsByUsernameIgnoreCase(candidate)) {
                return candidate;
            }
        }
        byte[] tail = new byte[4];
        random.nextBytes(tail);
        String name = "user_" + HexFormat.of().formatHex(tail);
        if (!name.matches(UsernameRules.INPUT_PATTERN)) { // cannot happen; the rule stays the single source
            throw new IllegalStateException("generated user name breaks UsernameRules: " + name);
        }
        return name;
    }

    private static String enc(String value) {
        return UriUtils.encode(value, StandardCharsets.UTF_8);
    }

    private String randomToken(int bytes) {
        byte[] b = new byte[bytes];
        random.nextBytes(b);
        return B64.encodeToString(b);
    }

    /** PKCE S256: base64url(SHA-256(verifier)). */
    static String challenge(String verifier) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return B64.encodeToString(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
