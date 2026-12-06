package com.samedesk.backend.race;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * An uninterrupted focus of one person in a commit-bonus room. Maps {@code focus_spans} (V13). Written only by
 * the upsert of {@link FocusSpanRepository}; a late-found commit is checked against it (github.CommitCreditService).
 */
@Entity
@Table(name = "focus_spans")
public class FocusSpan {

    @Id
    private UUID id;

    @Column(name = "room_id", nullable = false, updatable = false)
    private UUID roomId;

    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "started_at", nullable = false, updatable = false)
    private Instant startedAt;

    @Column(name = "ended_at", nullable = false)
    private Instant endedAt;

    protected FocusSpan() {
        // for JPA
    }

    public FocusSpan(UUID id, UUID roomId, UUID userId, Instant startedAt, Instant endedAt) {
        this.id = id;
        this.roomId = roomId;
        this.userId = userId;
        this.startedAt = startedAt;
        this.endedAt = endedAt;
    }

    public UUID getRoomId() {
        return roomId;
    }

    public UUID getUserId() {
        return userId;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }

    /** True when the moment falls inside the span (both ends included). */
    public boolean covers(Instant at) {
        return !startedAt.isAfter(at) && !endedAt.isBefore(at);
    }
}
