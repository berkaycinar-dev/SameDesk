package com.samedesk.backend.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * A registered account. Maps the {@code users} table (V2 migration).
 * Email is stored in lower case; username keeps the case the user typed
 * (uniqueness ignores case, enforced by a DB index).
 */
@Entity
@Table(name = "users")
public class User {

    /** User names of deleted accounts start with this; nobody may register or take such a name. */
    public static final String DELETED_USERNAME_PREFIX = "silinmis_";

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 254)
    private String email;

    @Column(nullable = false, length = 30)
    private String username;

    // Null for an account opened with Google that never set a password (V35).
    @Column(name = "password_hash", length = 100)
    private String passwordHash;

    // The linked Google account's stable id (id_token "sub", V35); null = not linked.
    @Column(name = "google_sub", length = 255)
    private String googleSub;

    // The Google address seen at the last link or Google sign-in, shown in the settings (V35).
    @Column(name = "google_email", length = 254)
    private String googleEmail;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Avatar JSON object (AvatarRules checked it), or null if never saved.
    @Column(length = 4096)
    private String avatar;

    // When the address was proven (V19); null = not verified.
    @Column(name = "email_verified_at")
    private Instant emailVerifiedAt;

    // Set when the account was deleted and anonymized (V20).
    @Column(name = "deleted_at")
    private Instant deletedAt;

    // Private registration (V25, R17): cannot sign in until the e-mail link is opened.
    @Column(name = "registration_pending", nullable = false)
    private boolean registrationPending;

    // Raised to end every access token issued before (V17, TokenVersions).
    @Column(name = "token_version", nullable = false)
    private int tokenVersion;

    // Name shown instead of the user name (V29, Y8); null = the user name is shown.
    @Column(name = "display_name", length = 160)
    private String displayName;

    // "What I am working on" line shown to room mates (V29, W8); null = none.
    @Column(name = "working_on", length = 240)
    private String workingOn;

    // Suspended by an admin (V40); null = not. Written with SQL only (AdminActionService): an entity saves all its
    // columns, so a profile change racing the suspension would otherwise write the old value back.
    @Column(name = "suspended_at", insertable = false, updatable = false)
    private Instant suspendedAt;

    // Set by the database trigger; the app never writes it.
    @Column(name = "updated_at", insertable = false, updatable = false)
    private Instant updatedAt;

    protected User() {
        // for JPA
    }

    public User(String email, String username, String passwordHash, Instant createdAt) {
        this.email = email;
        this.username = username;
        this.passwordHash = passwordHash;
        this.createdAt = createdAt;
    }

    public UUID getId() {
        return id;
    }

    public String getEmail() {
        return email;
    }

    public String getUsername() {
        return username;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    /** False for an account opened with Google that never set a password: password sign-in is refused. */
    public boolean hasPassword() {
        return passwordHash != null;
    }

    /**
     * An account opened with Google (V35): no password, the Google account linked, the address verified (Google
     * vouched for it with email_verified).
     */
    public static User fromGoogle(String email, String username, String googleSub, String googleEmail, Instant at) {
        User user = new User(email, username, null, at);
        user.linkGoogle(googleSub, googleEmail);
        user.markEmailVerified(at);
        return user;
    }

    public String getGoogleSub() {
        return googleSub;
    }

    public String getGoogleEmail() {
        return googleEmail;
    }

    public boolean isGoogleLinked() {
        return googleSub != null;
    }

    /** Links a Google account (uniqueness of the sub checked by the caller and the DB index). */
    public void linkGoogle(String sub, String email) {
        this.googleSub = sub;
        this.googleEmail = email;
    }

    /** Removes the Google link; the caller makes sure the account keeps a password. */
    public void unlinkGoogle() {
        this.googleSub = null;
        this.googleEmail = null;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public String getAvatar() {
        return avatar;
    }

    public Instant getEmailVerifiedAt() {
        return emailVerifiedAt;
    }

    public boolean isEmailVerified() {
        return emailVerifiedAt != null;
    }

    /** Marks the current address as proven; keeps the first time when it already was. Ends a pending registration. */
    public void markEmailVerified(Instant at) {
        if (emailVerifiedAt == null) {
            emailVerifiedAt = at;
        }
        registrationPending = false;
    }

    /** Registered privately and the e-mail link not opened yet: may not sign in (V25). */
    public boolean isRegistrationPending() {
        return registrationPending;
    }

    /** A private registration: the account waits for its e-mail link. */
    public void markRegistrationPending() {
        registrationPending = true;
    }

    public int getTokenVersion() {
        return tokenVersion;
    }

    /** Ends every access token issued so far (they carry the old number). See TokenVersions. */
    public void bumpTokenVersion() {
        tokenVersion++;
    }

    /** A new user name (format and uniqueness checked by the caller and the DB index). */
    public void changeUsername(String username) {
        this.username = username;
    }

    /** A new e-mail address (lower case), proven at {@code verifiedAt} by the link sent to it. */
    public void changeEmail(String email, Instant verifiedAt) {
        this.email = email;
        this.emailVerifiedAt = verifiedAt;
    }

    /** Suspended by an admin (V40): may not sign in, no token of it is valid. */
    public boolean isSuspended() {
        return suspendedAt != null;
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }

    /**
     * Account deletion: replaces everything that identifies the person (e-mail, user name, password hash, avatar,
     * verification) with values made from the id, marks the row deleted and ends every token. Nobody can sign in to
     * it again; rooms and race standings show the anonymous name.
     */
    public void anonymize(Instant at) {
        String compact = id.toString().replace("-", "");
        this.email = "deleted-" + compact + "@deleted.invalid";
        this.username = DELETED_USERNAME_PREFIX + compact.substring(0, 12);
        // Not a BCrypt hash: no password matches it.
        this.passwordHash = "deleted";
        this.googleSub = null;
        this.googleEmail = null;
        this.avatar = null;
        this.displayName = null;
        this.workingOn = null;
        this.emailVerifiedAt = null;
        this.deletedAt = at;
        this.tokenVersion++;
    }

    /** True for names only deleted accounts carry (see {@link #DELETED_USERNAME_PREFIX}). */
    public static boolean isReservedUsername(String username) {
        return username != null && username.toLowerCase(java.util.Locale.ROOT).startsWith(DELETED_USERNAME_PREFIX);
    }

    /** Sets a new BCrypt hash; the caller signs the user out everywhere. */
    public void changePasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getWorkingOn() {
        return workingOn;
    }

    /** ProfileRules checked both; null clears. */
    void changeProfileLine(String displayName, String workingOn) {
        this.displayName = displayName;
        this.workingOn = workingOn;
    }

    void changeAvatar(String avatarJson) {
        this.avatar = avatarJson;
    }
}
