package com.samedesk.backend.timer;

import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A Pomodoro length: focus minutes and break minutes. The id is "focus-break" ("25-5"), the same in the frontend.
 * Three ready-made presets earn completion bonuses (app.points.block-bonus, app.race.pomodoro-bonus); any other
 * length inside the limits is a custom one: focus {@value #MIN_FOCUS}-{@value #MAX_FOCUS} and break
 * {@value #MIN_BREAK}-{@value #MAX_BREAK} minutes, only the time counts.
 */
public final class TimerPreset {

    public static final int MIN_FOCUS = 5;
    public static final int MAX_FOCUS = 180;
    public static final int MIN_BREAK = 1;
    public static final int MAX_BREAK = 60;

    /**
     * Every id inside the limits, without leading zeros. Keep in step with the limits above and the CHECK
     * constraints of V38.
     */
    public static final String PATTERN = "([5-9]|[1-9][0-9]|1[0-7][0-9]|180)-([1-9]|[1-5][0-9]|60)";

    private static final Pattern ID = Pattern.compile(PATTERN);

    public static final TimerPreset P25_5 = new TimerPreset("25-5", 25, 5);
    public static final TimerPreset P50_10 = new TimerPreset("50-10", 50, 10);
    public static final TimerPreset P90_15 = new TimerPreset("90-15", 90, 15);

    public static final TimerPreset DEFAULT = P25_5;

    private static final List<TimerPreset> READY_MADE = List.of(P25_5, P50_10, P90_15);

    private final String id;
    private final int focusMinutes;
    private final int breakMinutes;

    private TimerPreset(String id, int focusMinutes, int breakMinutes) {
        this.id = id;
        this.focusMinutes = focusMinutes;
        this.breakMinutes = breakMinutes;
    }

    /** The ready-made preset or the custom length with this id; empty when the id is malformed or out of limits. */
    public static Optional<TimerPreset> find(String id) {
        if (id == null) {
            return Optional.empty();
        }
        Optional<TimerPreset> ready = READY_MADE.stream().filter(p -> p.id.equals(id)).findFirst();
        if (ready.isPresent()) {
            return ready;
        }
        Matcher m = ID.matcher(id);
        return m.matches()
                ? Optional.of(new TimerPreset(id, Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2))))
                : Optional.empty();
    }

    /** For stored values, which the database already restricts to valid ids. */
    public static TimerPreset of(String id) {
        return find(id).orElseThrow(() -> new IllegalStateException("Unknown timer preset: " + id));
    }

    public String id() {
        return id;
    }

    /** True for a length the person typed in (not one of the ready-made presets). */
    public boolean custom() {
        return !READY_MADE.contains(this);
    }

    public int focusSeconds() {
        return focusMinutes * 60;
    }

    public int breakSeconds() {
        return breakMinutes * 60;
    }

    public int seconds(TimerPhase phase) {
        return phase == TimerPhase.FOCUS ? focusSeconds() : breakSeconds();
    }
}
