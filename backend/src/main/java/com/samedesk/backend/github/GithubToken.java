package com.samedesk.backend.github;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * A linked person's GitHub App user token, encrypted ({@link GithubTokenCipher}). Maps {@code github_tokens}
 * (V13). Goes with the link (ON DELETE CASCADE). Read and written only by {@link GithubTokenService}.
 */
@Entity
@Table(name = "github_tokens")
public class GithubToken {

    @Id
    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "access_token", nullable = false)
    private String accessToken;

    @Column(name = "access_expires_at")
    private Instant accessExpiresAt;

    @Column(name = "refresh_token")
    private String refreshToken;

    @Column(name = "refresh_expires_at")
    private Instant refreshExpiresAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected GithubToken() {
        // for JPA
    }

    /** accessToken and refreshToken are already encrypted. */
    public GithubToken(UUID userId, String accessToken, Instant accessExpiresAt, String refreshToken,
                       Instant refreshExpiresAt, Instant updatedAt) {
        this.userId = userId;
        replace(accessToken, accessExpiresAt, refreshToken, refreshExpiresAt, updatedAt);
    }

    /** A refreshed pair replaces the old one (GitHub retires the old pair on refresh). */
    public void replace(String accessToken, Instant accessExpiresAt, String refreshToken, Instant refreshExpiresAt,
                        Instant updatedAt) {
        this.accessToken = accessToken;
        this.accessExpiresAt = accessExpiresAt;
        this.refreshToken = refreshToken;
        this.refreshExpiresAt = refreshExpiresAt;
        this.updatedAt = updatedAt;
    }

    public UUID getUserId() {
        return userId;
    }

    public String getAccessToken() {
        return accessToken;
    }

    public Instant getAccessExpiresAt() {
        return accessExpiresAt;
    }

    public String getRefreshToken() {
        return refreshToken;
    }

    public Instant getRefreshExpiresAt() {
        return refreshExpiresAt;
    }
}
