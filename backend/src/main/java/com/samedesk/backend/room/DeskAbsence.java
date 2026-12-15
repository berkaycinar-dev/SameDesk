package com.samedesk.backend.room;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.time.Instant;

/**
 * A finished stretch of a visit spent away from the desk (status AWAY or BREAK), [startedAt, endedAt). Maps
 * {@code room_session_absences} (V24) through {@link RoomSession#getAbsences()}.
 */
@Embeddable
public class DeskAbsence {

    @Column(name = "started_at", nullable = false, updatable = false)
    private Instant startedAt;

    @Column(name = "ended_at", nullable = false, updatable = false)
    private Instant endedAt;

    protected DeskAbsence() {
        // for JPA
    }

    public DeskAbsence(Instant startedAt, Instant endedAt) {
        this.startedAt = startedAt;
        this.endedAt = endedAt;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }
}
