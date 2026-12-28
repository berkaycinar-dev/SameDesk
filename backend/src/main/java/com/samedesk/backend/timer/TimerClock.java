package com.samedesk.backend.timer;

import com.samedesk.backend.common.error.BusinessRuleException;
import jakarta.persistence.Column;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.MappedSuperclass;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * The timer rules, shared by a person's own timer ({@link TimerState}, {@code timer_states}) and a room's shared
 * timer ({@link RoomTimer}, {@code room_timers}). Both tables have the same columns; only the key differs. The rules
 * can be tested without a database.
 *
 * The timer does not tick. POMODORO keeps {@code endsAt} while RUNNING; STOPWATCH keeps {@code startedAt} while
 * RUNNING and the seconds counted before it in {@code elapsedSeconds}. {@link #settle} works out what happened since
 * the last look, and {@link #apply} runs one command. Every change adds 1 to {@code version}. Callers hold a row lock
 * while they use this class.
 */
@MappedSuperclass
public abstract class TimerClock {

    /** One stopwatch run stops by itself after this long (same as the site and the room sessions: 240 min). */
    public static final Duration MAX_STOPWATCH_RUN = Duration.ofMinutes(240);

    /** A phase that ran out by itself, and when. Only POMODORO phases run out. */
    public record Finished(TimerPhase phase, Instant endedAt) {
    }

    /** What {@link #apply} did, for the event to publish. */
    public enum Change {
        STARTED,
        PAUSED,
        RESET
    }

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private TimerMode mode;

    @Column(nullable = false, length = 10)
    private String preset;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private TimerPhase phase;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private TimerStatus status;

    @Column(name = "ends_at")
    private Instant endsAt;

    /** Pomodoro: seconds left. Exact while IDLE or PAUSED; while RUNNING it is the phase length (endsAt is the truth). */
    @Column(name = "remaining_seconds", nullable = false)
    private int remainingSeconds;

    /** Stopwatch: when the current run started (only while RUNNING). */
    @Column(name = "started_at")
    private Instant startedAt;

    /** Stopwatch: seconds counted before the current run (all of them while PAUSED). */
    @Column(name = "elapsed_seconds", nullable = false)
    private int elapsedSeconds;

    @Column(nullable = false)
    private long version;

    @Column(name = "completed_focus_blocks", nullable = false)
    private int completedFocusBlocks;

    protected TimerClock() {
        // for JPA
    }

    /** Sets a fresh idle pomodoro with the default preset (for new rows built in Java). */
    protected final void initIdle() {
        mode = TimerMode.POMODORO;
        preset = TimerPreset.DEFAULT.id();
        toIdle();
    }

    /**
     * Applies what happened while nobody looked. POMODORO: if the running phase has ended, the next phase starts
     * from the exact end time (so nothing drifts); if that phase has also ended, nobody was around and the timer stops
     * at IDLE and waits for a new START. Returns the phases that ran out (0 to 2). STOPWATCH: a run longer than
     * {@link #MAX_STOPWATCH_RUN} is paused at that limit (a forgotten stopwatch does not count for hours); nothing
     * "runs out", so the list is empty. Compare {@link #getVersion} before and after to see if anything changed.
     */
    public List<Finished> settle(Instant now) {
        List<Finished> finished = new ArrayList<>();
        if (status != TimerStatus.RUNNING) {
            return finished;
        }
        if (mode == TimerMode.STOPWATCH) {
            Instant limit = startedAt.plus(MAX_STOPWATCH_RUN);
            if (!limit.isAfter(now)) {
                stopRun(limit);
                status = TimerStatus.PAUSED;
                version++;
            }
            return finished;
        }
        if (endsAt.isAfter(now)) {
            return finished;
        }
        TimerPreset p = TimerPreset.of(preset);
        Instant ended = endsAt;
        finished.add(new Finished(phase, ended));
        if (phase == TimerPhase.FOCUS) {
            completedFocusBlocks++;
        }
        TimerPhase next = other(phase);
        Instant nextEnd = ended.plusSeconds(p.seconds(next));
        if (nextEnd.isAfter(now)) {
            phase = next;
            remainingSeconds = p.seconds(next);
            endsAt = nextEnd;
        } else {
            if (next == TimerPhase.BREAK) {
                finished.add(new Finished(TimerPhase.BREAK, nextEnd));
            }
            toIdle();
        }
        version++;
        return finished;
    }

    /** {@link #apply(TimerCommandType, String, TimerMode, Instant)} without a mode (every command but SET_MODE). */
    public Change apply(TimerCommandType type, String newPreset, Instant now) {
        return apply(type, newPreset, null, now);
    }

    /**
     * Runs one command on a settled timer. Throws 409 INVALID_TIMER_TRANSITION when the command does not fit the
     * current status, 409 INVALID_PRESET for an unknown preset, 409 INVALID_TIMER_MODE for SET_MODE without a mode.
     *
     * STOPWATCH: START / RESUME run it, PAUSE stops it and keeps the time. SKIP is the break: from focus (running or
     * paused, after it has counted something) it stops and goes to BREAK keeping the time; from BREAK it runs on from
     * where it stopped. RESET clears the time. SET_PRESET and SET_MODE reset the timer.
     */
    public Change apply(TimerCommandType type, String newPreset, TimerMode newMode, Instant now) {
        Change change = switch (type) {
            case SET_PRESET -> {
                preset = TimerPreset.find(newPreset)
                        .orElseThrow(() -> new BusinessRuleException("INVALID_PRESET",
                                "Unknown preset. Use \"focus-break\" minutes: focus 5-180, break 1-60 (e.g. 25-5)."))
                        .id();
                toIdle();
                yield Change.RESET;
            }
            case SET_MODE -> {
                if (newMode == null) {
                    throw new BusinessRuleException("INVALID_TIMER_MODE", "SET_MODE needs a mode: POMODORO or STOPWATCH.");
                }
                mode = newMode;
                toIdle();
                yield Change.RESET;
            }
            case RESET -> {
                toIdle();
                yield Change.RESET;
            }
            default -> mode == TimerMode.STOPWATCH ? applyStopwatch(type, now) : applyPomodoro(type, now);
        };
        version++;
        return change;
    }

    private Change applyPomodoro(TimerCommandType type, Instant now) {
        switch (type) {
            case START -> {
                require(status == TimerStatus.IDLE, type);
                run(now);
                return Change.STARTED;
            }
            case PAUSE -> {
                require(status == TimerStatus.RUNNING, type);
                remainingSeconds = (int) Math.max(1, secondsLeft(now));
                status = TimerStatus.PAUSED;
                endsAt = null;
                return Change.PAUSED;
            }
            case RESUME -> {
                require(status == TimerStatus.PAUSED, type);
                run(now);
                return Change.STARTED;
            }
            case SKIP -> {
                require(status == TimerStatus.RUNNING || status == TimerStatus.PAUSED, type);
                phase = other(phase);
                remainingSeconds = TimerPreset.of(preset).seconds(phase);
                run(now);
                return Change.STARTED;
            }
            default -> throw new IllegalStateException("Unhandled command: " + type);
        }
    }

    private Change applyStopwatch(TimerCommandType type, Instant now) {
        switch (type) {
            case START -> {
                require(status == TimerStatus.IDLE, type);
                startRun(now);
                return Change.STARTED;
            }
            case PAUSE -> {
                require(status == TimerStatus.RUNNING, type);
                stopRun(now);
                status = TimerStatus.PAUSED;
                return Change.PAUSED;
            }
            case RESUME -> {
                require(status == TimerStatus.PAUSED, type);
                phase = TimerPhase.FOCUS;
                startRun(now);
                return Change.STARTED;
            }
            case SKIP -> {
                if (phase == TimerPhase.BREAK) {
                    phase = TimerPhase.FOCUS;
                    startRun(now);
                    return Change.STARTED;
                }
                require(status == TimerStatus.RUNNING || status == TimerStatus.PAUSED, type);
                if (status == TimerStatus.RUNNING) {
                    stopRun(now);
                }
                status = TimerStatus.PAUSED;
                phase = TimerPhase.BREAK;
                return Change.PAUSED;
            }
            default -> throw new IllegalStateException("Unhandled command: " + type);
        }
    }

    /** Pomodoro: seconds left as of {@code now}, rounded up. A stopwatch has no end: its phase length. */
    public int remainingAt(Instant now) {
        return status == TimerStatus.RUNNING && mode == TimerMode.POMODORO
                ? (int) Math.max(0, secondsLeft(now)) : remainingSeconds;
    }

    /** Stopwatch: whole seconds counted as of {@code now}. Always 0 for a pomodoro. */
    public int elapsedAt(Instant now) {
        if (mode != TimerMode.STOPWATCH) {
            return 0;
        }
        return status == TimerStatus.RUNNING ? elapsedSeconds + runSeconds(startedAt, now) : elapsedSeconds;
    }

    public int totalSeconds() {
        return TimerPreset.of(preset).seconds(phase);
    }

    private void run(Instant now) {
        status = TimerStatus.RUNNING;
        endsAt = now.plusSeconds(remainingSeconds);
    }

    private void startRun(Instant now) {
        status = TimerStatus.RUNNING;
        startedAt = now;
    }

    /** Adds the current run (up to {@code at}) to the counted seconds. The caller sets the new status. */
    private void stopRun(Instant at) {
        elapsedSeconds += runSeconds(startedAt, at);
        startedAt = null;
    }

    private void toIdle() {
        phase = TimerPhase.FOCUS;
        status = TimerStatus.IDLE;
        endsAt = null;
        startedAt = null;
        elapsedSeconds = 0;
        remainingSeconds = TimerPreset.of(preset).focusSeconds();
    }

    private long secondsLeft(Instant now) {
        long millis = Duration.between(now, endsAt).toMillis();
        return (millis + 999) / 1000;
    }

    /** Whole seconds of a run, capped at the run limit. */
    static int runSeconds(Instant from, Instant to) {
        long seconds = Math.max(0, Duration.between(from, to).getSeconds());
        return (int) Math.min(seconds, MAX_STOPWATCH_RUN.getSeconds());
    }

    private void require(boolean ok, TimerCommandType type) {
        if (!ok) {
            throw new BusinessRuleException("INVALID_TIMER_TRANSITION",
                    type + " is not possible while the timer is " + status + ".");
        }
    }

    private static TimerPhase other(TimerPhase p) {
        return p == TimerPhase.FOCUS ? TimerPhase.BREAK : TimerPhase.FOCUS;
    }

    public TimerMode getMode() {
        return mode;
    }

    public String getPreset() {
        return preset;
    }

    public TimerPhase getPhase() {
        return phase;
    }

    public TimerStatus getStatus() {
        return status;
    }

    public Instant getEndsAt() {
        return endsAt;
    }

    public int getRemainingSeconds() {
        return remainingSeconds;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public int getElapsedSeconds() {
        return elapsedSeconds;
    }

    public long getVersion() {
        return version;
    }

    public int getCompletedFocusBlocks() {
        return completedFocusBlocks;
    }
}
