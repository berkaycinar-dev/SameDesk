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

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 254)
    private String email;

    @Column(nullable = false, length = 30)
    private String username;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Avatar JSON object (AvatarRules checked it), or null if never saved.
    @Column(length = 4096)
    private String avatar;

    // When the address was proven (V19); null = not verified.
    @Column(name = "email_verified_at")
    private Instant emailVerifiedAt;

    // Raised to end every access token issued before (V17, TokenVersions).
    @Column(name = "token_version", nullable = false)
    private int tokenVersion;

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

    /** Marks the current address as proven; keeps the first time when it already was. */
    public void markEmailVerified(Instant at) {
        if (emailVerifiedAt == null) {
            emailVerifiedAt = at;
        }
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

    /** Sets a new BCrypt hash; the caller signs the user out everywhere. */
    public void changePasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    void changeAvatar(String avatarJson) {
        this.avatar = avatarJson;
    }
}
