package com.samedesk.backend.github;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * A SameDesk account's linked GitHub account. Maps {@code github_links} (V12). The user token is kept apart,
 * encrypted ({@link GithubToken}, V13).
 */
@Entity
@Table(name = "github_links")
public class GithubLink {

    @Id
    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "github_user_id", nullable = false, updatable = false)
    private long githubUserId;

    @Column(name = "login", nullable = false, length = 39)
    private String login;

    @Column(name = "linked_at", nullable = false, updatable = false)
    private Instant linkedAt;

    protected GithubLink() {
        // for JPA
    }

    public GithubLink(UUID userId, long githubUserId, String login, Instant linkedAt) {
        this.userId = userId;
        this.githubUserId = githubUserId;
        this.login = login;
        this.linkedAt = linkedAt;
    }

    public UUID getUserId() {
        return userId;
    }

    public long getGithubUserId() {
        return githubUserId;
    }

    public String getLogin() {
        return login;
    }

    public Instant getLinkedAt() {
        return linkedAt;
    }
}
