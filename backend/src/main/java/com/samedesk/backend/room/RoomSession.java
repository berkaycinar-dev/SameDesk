package com.samedesk.backend.room;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/** One visit of one user to one room. Maps the {@code room_sessions} table (V5). Open while endedAt is null. */
@Entity
@Table(name = "room_sessions")
public class RoomSession {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "room_id", nullable = false, updatable = false)
    private UUID roomId;

    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "started_at", nullable = false, updatable = false)
    private Instant startedAt;

    @Column(name = "last_seen_at", nullable = false)
    private Instant lastSeenAt;

    @Column(name = "ended_at")
    private Instant endedAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "end_reason", length = 10)
    private SessionEndReason endReason;

    // Desk seat (0-based), given on enter and kept for the visit. Null only for sessions older than V9.
    @Column(name = "seat")
    private Integer seat;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private PresenceStatus status = PresenceStatus.IDLE;

    // Break spot id while on BREAK, otherwise null (V9 CHECK).
    @Column(name = "break_spot", length = 40)
    private String breakSpot;

    // Which place of the break spot (0-based), set together with breakSpot (V9 CHECK).
    @Column(name = "break_slot")
    private Integer breakSlot;

    @Column(name = "status_since", nullable = false)
    private Instant statusSince;

    // Race focus tracking (V11): set only while FOCUS. Focus time up to focusCountedAt is already counted.
    @Enumerated(EnumType.STRING)
    @Column(name = "focus_mode", length = 10)
    private FocusMode focusMode;

    @Column(name = "focus_counted_at")
    private Instant focusCountedAt;

    // When the last focus of this visit ended (V12): a commit pushed shortly after still counts.
    @Column(name = "focus_ended_at")
    private Instant focusEndedAt;

    // Pomodoro focus time in this visit since the last credited pomodoro.
    @Column(name = "pomodoro_seconds", nullable = false)
    private int pomodoroSeconds;

    // Finished stretches away from the desk (V24, H8). Only added to; the running one is status + statusSince.
    @ElementCollection
    @CollectionTable(name = "room_session_absences", joinColumns = @JoinColumn(name = "session_id"))
    private List<DeskAbsence> absences = new ArrayList<>();

    /** Focus time counted by {@link #takeFocus}: [from, to) in whole seconds, with the timer it ran on. */
    public record FocusStretch(Instant from, Instant to, FocusMode mode) {
        public long seconds() {
            return Duration.between(from, to).getSeconds();
        }
    }

    protected RoomSession() {
        // for JPA
    }

    public RoomSession(UUID roomId, UUID userId, Instant startedAt) {
        this.roomId = roomId;
        this.userId = userId;
        this.startedAt = startedAt;
        this.lastSeenAt = startedAt;
        this.statusSince = startedAt;
    }

    public UUID getId() {
        return id;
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

    public Instant getLastSeenAt() {
        return lastSeenAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }

    public SessionEndReason getEndReason() {
        return endReason;
    }

    public boolean isOpen() {
        return endedAt == null;
    }

    public PresenceStatus getStatus() {
        return status;
    }

    public String getBreakSpot() {
        return breakSpot;
    }

    public Instant getStatusSince() {
        return statusSince;
    }

    public Integer getBreakSlot() {
        return breakSlot;
    }

    public Integer getSeat() {
        return seat;
    }

    public FocusMode getFocusMode() {
        return focusMode;
    }

    public Instant getFocusCountedAt() {
        return focusCountedAt;
    }

    public Instant getFocusEndedAt() {
        return focusEndedAt;
    }

    public int getPomodoroSeconds() {
        return pomodoroSeconds;
    }

    /** Finished stretches of this visit away from the desk, oldest first. Lazy: read inside a transaction. */
    public List<DeskAbsence> getAbsences() {
        return Collections.unmodifiableList(absences);
    }

    /** AWAY and BREAK are away from the desk; IDLE and FOCUS are at it (H8). */
    public static boolean isAwayFromDesk(PresenceStatus status) {
        return status == PresenceStatus.AWAY || status == PresenceStatus.BREAK;
    }

    /** Keeps the stretch of the current status if it was away from the desk, up to {@code until}. */
    private void closeAbsence(Instant until) {
        if (isAwayFromDesk(status) && until.isAfter(statusSince)) {
            absences.add(new DeskAbsence(statusSince, until));
        }
    }

    /** Gives the desk seat. RoomSessionService picks a free one under the room lock. */
    public void takeSeat(int seat) {
        this.seat = seat;
    }

    /**
     * Sets what the person is doing. The spot and its place are kept only on BREAK (and only together).
     * statusSince moves only when the status itself changes (walking to another spot during the same
     * break keeps it). Counts as a heartbeat. Call {@link #takeFocus} first, so the focus time before the
     * change is counted with the old status and timer.
     *
     * @param mode the timer used while FOCUS (null = POMODORO); ignored for the other statuses
     */
    public void changeStatus(PresenceStatus next, String spot, Integer slot, FocusMode mode, Instant now) {
        if (!isOpen()) {
            return;
        }
        boolean wasFocus = status == PresenceStatus.FOCUS;
        if (next != status) {
            closeAbsence(now);
            statusSince = now;
        }
        status = next;
        boolean atSpot = next == PresenceStatus.BREAK && spot != null && slot != null;
        breakSpot = atSpot ? spot : null;
        breakSlot = atSpot ? slot : null;
        if (next == PresenceStatus.FOCUS) {
            focusMode = mode != null ? mode : FocusMode.POMODORO;
            if (!wasFocus || focusCountedAt == null) {
                focusCountedAt = now;
            }
        } else {
            if (wasFocus) {
                focusEndedAt = now;
            }
            focusMode = null;
            focusCountedAt = null;
        }
        touch(now);
    }

    /** Same, with the default timer (pomodoro). */
    public void changeStatus(PresenceStatus next, String spot, Integer slot, Instant now) {
        changeStatus(next, spot, slot, null, now);
    }

    /**
     * Counts the focus time since the last count, in whole seconds (the rest waits for the next count, so
     * frequent heartbeats lose nothing). Pomodoro time is also added to {@link #getPomodoroSeconds}.
     *
     * @return the counted stretch, or null when not focusing or no whole second passed. A FOCUS session
     *         without a mark (opened before V11) starts counting now.
     */
    public FocusStretch takeFocus(Instant now) {
        if (!isOpen() || status != PresenceStatus.FOCUS) {
            return null;
        }
        if (focusMode == null) {
            focusMode = FocusMode.POMODORO;
        }
        if (focusCountedAt == null) {
            focusCountedAt = now;
            return null;
        }
        long seconds = Duration.between(focusCountedAt, now).getSeconds();
        if (seconds <= 0) {
            return null;
        }
        Instant from = focusCountedAt;
        focusCountedAt = from.plusSeconds(seconds);
        if (focusMode == FocusMode.POMODORO) {
            pomodoroSeconds = (int) Math.min(Integer.MAX_VALUE, pomodoroSeconds + seconds);
        }
        return new FocusStretch(from, focusCountedAt, focusMode);
    }

    /**
     * Same, but one uninterrupted FOCUS stretch counts at most {@code maxFocus}: a timer left running in a
     * forgotten tab keeps sending heartbeats, so the server ends the focus itself at statusSince + maxFocus
     * (the person is then IDLE, at the desk) and counts nothing after it. Starting FOCUS again (a status
     * change) begins a new stretch.
     *
     * @return the counted stretch (never past the cap), or null
     */
    public FocusStretch takeFocus(Instant now, Duration maxFocus) {
        if (!isOpen() || status != PresenceStatus.FOCUS) {
            return takeFocus(now);
        }
        Instant cap = statusSince.plus(maxFocus);
        if (now.isBefore(cap)) {
            return takeFocus(now);
        }
        FocusStretch stretch = focusCountedAt != null && focusCountedAt.isBefore(cap) ? takeFocus(cap) : null;
        changeStatus(PresenceStatus.IDLE, null, null, cap);
        return stretch;
    }

    /** True when the session is open but its last heartbeat is older than the cutoff (connection lost). */
    public boolean isStale(Instant cutoff) {
        return isOpen() && lastSeenAt.isBefore(cutoff);
    }

    /**
     * Closes a session whose connection was lost, the way the sweeper does: reason TIMEOUT, ended at the
     * last heartbeat. Focus is counted only up to the last heartbeat, never up to now.
     *
     * @return the focus not counted yet (up to the last heartbeat), or null
     */
    public FocusStretch timeOut(Duration maxFocus) {
        if (!isOpen()) {
            return null;
        }
        Instant at = lastSeenAt;
        FocusStretch stretch = takeFocus(at, maxFocus);
        if (status == PresenceStatus.FOCUS) {
            changeStatus(PresenceStatus.IDLE, null, null, at);
        }
        end(SessionEndReason.TIMEOUT, at);
        return stretch;
    }

    /** A finished pomodoro was credited: the next one needs its own focus time. */
    public void pomodoroCredited() {
        pomodoroSeconds = 0;
    }

    /** Marks the user as still connected. Ignored once the session has ended. */
    public void touch(Instant now) {
        if (isOpen() && now.isAfter(lastSeenAt)) {
            lastSeenAt = now;
        }
    }

    /** Closes the session. Ignored if it is already closed. */
    public void end(SessionEndReason reason, Instant now) {
        if (!isOpen()) {
            return;
        }
        this.endedAt = now.isBefore(startedAt) ? startedAt : now;
        this.endReason = reason;
        closeAbsence(endedAt);
    }
}
