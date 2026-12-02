package com.samedesk.backend.github;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/** A commit that earned race points. Maps {@code github_commit_credits} (V12). Rows are never changed. */
@Entity
@Table(name = "github_commit_credits")
public class CommitCredit {

    @Id
    @Column(name = "sha", nullable = false, updatable = false, length = 40)
    private String sha;

    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "room_id", nullable = false, updatable = false)
    private UUID roomId;

    @Column(name = "period_start", nullable = false, updatable = false)
    private LocalDate periodStart;

    @Column(name = "points", nullable = false, updatable = false)
    private int points;

    @Column(name = "repository", nullable = false, updatable = false, length = 140)
    private String repository;

    @Column(name = "pushed_at", nullable = false, updatable = false)
    private Instant pushedAt;

    protected CommitCredit() {
        // for JPA
    }

    public CommitCredit(String sha, UUID userId, UUID roomId, LocalDate periodStart, int points, String repository,
                        Instant pushedAt) {
        this.sha = sha;
        this.userId = userId;
        this.roomId = roomId;
        this.periodStart = periodStart;
        this.points = points;
        this.repository = repository;
        this.pushedAt = pushedAt;
    }

    public String getSha() {
        return sha;
    }

    public UUID getUserId() {
        return userId;
    }

    public UUID getRoomId() {
        return roomId;
    }

    public int getPoints() {
        return points;
    }

    public Instant getPushedAt() {
        return pushedAt;
    }
}
