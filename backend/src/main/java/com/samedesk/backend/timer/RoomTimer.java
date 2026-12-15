package com.samedesk.backend.timer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/**
 * A room's shared timer (W11): one per room, driven by the owner, seen by everyone inside. Maps {@code room_timers}
 * (V32). Same columns and rules as a person's timer ({@link TimerClock}); it earns no points by itself, each person's
 * focus is still counted by their own room session.
 */
@Entity
@Table(name = "room_timers")
public class RoomTimer extends TimerClock {

    @Id
    @Column(name = "room_id", nullable = false, updatable = false)
    private UUID roomId;

    protected RoomTimer() {
        // for JPA
    }

    /** A fresh idle pomodoro with the default preset. */
    public static RoomTimer idle(UUID roomId) {
        RoomTimer t = new RoomTimer();
        t.roomId = roomId;
        t.initIdle();
        return t;
    }

    public UUID getRoomId() {
        return roomId;
    }
}
