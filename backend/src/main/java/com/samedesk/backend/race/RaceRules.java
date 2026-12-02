package com.samedesk.backend.race;

import com.samedesk.backend.timer.TimerPreset;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * The race arithmetic: race periods and points. Pure: no database, no clock.
 *
 * Points = whole focus minutes x perFocusMinute
 *        + one stopwatch bonus for every stopwatchBonusMinutes of stopwatch time in the period
 *        + the bonus of every finished pomodoro (25-5: 10, 50-10: 25, 90-15: 50 by default)
 *        + the points of every counted commit (commit-bonus rooms, see github.CommitRules).
 * So a 25 minute pomodoro is worth 35, 50 minutes 75, 90 minutes 140, and 30 stopwatch minutes 40.
 */
@Component
@EnableConfigurationProperties(RaceProperties.class)
public class RaceRules {

    /** Seconds of focus that fall into one race period. */
    public record Slice(LocalDate periodStart, long seconds) {
    }

    /** One person's points in a period, split so the standings can show where they came from. */
    public record Score(long points, long focusMinutes, int pomodoros, long stopwatchBonuses, int commits) {

        public Score(long points, long focusMinutes, int pomodoros, long stopwatchBonuses) {
            this(points, focusMinutes, pomodoros, stopwatchBonuses, 0);
        }
    }

    private final int perFocusMinute;
    private final Map<String, Integer> pomodoroBonus;
    private final int stopwatchBonusSeconds;
    private final int stopwatchBonus;
    private final double minBlockShare;
    private final Duration reconnectGrace;
    private final ZoneId zone;

    public RaceRules(RaceProperties p) {
        this.perFocusMinute = Math.max(0, p.perFocusMinute());
        this.pomodoroBonus = p.pomodoroBonus() == null ? Map.of() : Map.copyOf(p.pomodoroBonus());
        this.stopwatchBonusSeconds = Math.max(60, p.stopwatchBonusMinutes() * 60);
        this.stopwatchBonus = Math.max(0, p.stopwatchBonus());
        this.minBlockShare = Math.min(1, Math.max(0, p.minBlockShare()));
        this.reconnectGrace = Duration.ofSeconds(Math.max(0, p.reconnectGraceSeconds()));
        this.zone = ZoneId.of(p.zone());
    }

    /** First day of the period that contains the moment. */
    public LocalDate periodStart(RacePeriod period, Instant at) {
        LocalDate day = at.atZone(zone).toLocalDate();
        return period == RacePeriod.WEEKLY ? day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)) : day;
    }

    /** When the period that starts on that day ends (the scores start again). */
    public Instant periodEnd(RacePeriod period, LocalDate start) {
        return start.plusDays(period == RacePeriod.WEEKLY ? 7 : 1).atStartOfDay(zone).toInstant();
    }

    /**
     * Splits [from, to) at period boundaries (focus across midnight goes half to each day). The seconds
     * add up to the whole seconds of the stretch.
     */
    public List<Slice> split(RacePeriod period, Instant from, Instant to) {
        List<Slice> slices = new ArrayList<>();
        long total = Duration.between(from, to).getSeconds();
        if (total <= 0) {
            return slices;
        }
        long given = 0;
        Instant cursor = from;
        while (given < total) {
            LocalDate start = periodStart(period, cursor);
            Instant end = periodEnd(period, start);
            long seconds = end.isBefore(to) ? Duration.between(cursor, end).getSeconds() : total - given;
            seconds = Math.min(seconds, total - given);
            if (seconds > 0) {
                slices.add(new Slice(start, seconds));
                given += seconds;
            }
            if (!end.isAfter(cursor)) {
                break; // cannot happen with a real zone; guards the loop
            }
            cursor = end;
        }
        return slices;
    }

    /** Bonus of a finished pomodoro with this preset (0 when none is set). */
    public int pomodoroBonus(String preset) {
        return Math.max(0, pomodoroBonus.getOrDefault(preset, 0));
    }

    /** Focus seconds the server must have seen in the room for a finished pomodoro of this preset. */
    public int requiredBlockSeconds(TimerPreset preset) {
        return (int) Math.ceil(preset.focusSeconds() * minBlockShare);
    }

    public Duration reconnectGrace() {
        return reconnectGrace;
    }

    public Score score(long focusSeconds, long stopwatchSeconds, int pomodoros, int pomodoroPoints) {
        return score(focusSeconds, stopwatchSeconds, pomodoros, pomodoroPoints, 0, 0);
    }

    /** With the commit bonus: commit points are stored as they were when each commit was counted. */
    public Score score(long focusSeconds, long stopwatchSeconds, int pomodoros, int pomodoroPoints, int commits,
                       int commitPoints) {
        long minutes = Math.max(0, focusSeconds) / 60;
        long bonuses = Math.max(0, stopwatchSeconds) / stopwatchBonusSeconds;
        long points = minutes * perFocusMinute + bonuses * stopwatchBonus + Math.max(0, pomodoroPoints)
                + Math.max(0, commitPoints);
        return new Score(points, minutes, Math.max(0, pomodoros), bonuses, Math.max(0, commits));
    }
}
