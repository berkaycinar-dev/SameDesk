package com.samedesk.backend.timer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/**
 * One user's own timer (pomodoro or stopwatch). Maps the {@code timer_states} table (V6, mode and stopwatch columns
 * V32). The rules are in {@link TimerClock}.
 */
@Entity
@Table(name = "timer_states")
public class TimerState extends TimerClock {

    @Id
    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    protected TimerState() {
        // for JPA
    }

    /** A fresh idle pomodoro with the default preset. */
    public static TimerState idle(UUID userId) {
        TimerState s = new TimerState();
        s.userId = userId;
        s.initIdle();
        return s;
    }

    public UUID getUserId() {
        return userId;
    }
}
