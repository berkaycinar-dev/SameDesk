package com.samedesk.backend.race;

import static org.assertj.core.api.Assertions.assertThat;

import com.samedesk.backend.timer.TimerPreset;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RaceRulesTest {

    private final RaceRules rules = new RaceRules(new RaceProperties(1,
            Map.of("25-5", 10, "50-10", 25, "90-15", 50), 30, 10, 0.8, 300, "Europe/Istanbul"));

    @Test
    void pointsAddMinutesStopwatchBonusesAndPomodoroBonuses() {
        // 61.5 focus minutes, 59 of them on the stopwatch (one 30-minute bonus), one 25-5 pomodoro
        RaceRules.Score s = rules.score(61 * 60 + 30, 59 * 60, 1, 10);

        assertThat(s.focusMinutes()).isEqualTo(61);
        assertThat(s.stopwatchBonuses()).isEqualTo(1);
        assertThat(s.points()).isEqualTo(61 + 10 + 10);
    }

    @Test
    void longerPomodorosAreWorthMorePerMinute() {
        assertThat(rules.score(25 * 60, 0, 1, rules.pomodoroBonus("25-5")).points()).isEqualTo(35);
        assertThat(rules.score(50 * 60, 0, 1, rules.pomodoroBonus("50-10")).points()).isEqualTo(75);
        assertThat(rules.score(90 * 60, 0, 1, rules.pomodoroBonus("90-15")).points()).isEqualTo(140);
        assertThat(rules.score(30 * 60, 30 * 60, 0, 0).points()).isEqualTo(40);
    }

    @Test
    void aFinishedPomodoroNeedsMostOfItsFocusTime() {
        assertThat(rules.requiredBlockSeconds(TimerPreset.P25_5)).isEqualTo(20 * 60);
        assertThat(rules.requiredBlockSeconds(TimerPreset.P90_15)).isEqualTo(72 * 60);
    }

    @Test
    void dailyPeriodsFollowTheIstanbulDay() {
        // 21:30 UTC is 00:30 the next day in Istanbul
        Instant at = Instant.parse("2026-12-01T21:30:00Z");

        assertThat(rules.periodStart(RacePeriod.DAILY, at)).isEqualTo(LocalDate.parse("2026-12-02"));
        assertThat(rules.periodEnd(RacePeriod.DAILY, LocalDate.parse("2026-12-02")))
                .isEqualTo(Instant.parse("2026-12-02T21:00:00Z"));
    }

    @Test
    void weeklyPeriodsStartOnMonday() {
        // Sunday 2026-12-06 evening, Istanbul
        Instant sunday = Instant.parse("2026-12-06T18:00:00Z");

        assertThat(rules.periodStart(RacePeriod.WEEKLY, sunday)).isEqualTo(LocalDate.parse("2026-11-30"));
        assertThat(rules.periodEnd(RacePeriod.WEEKLY, LocalDate.parse("2026-11-30")))
                .isEqualTo(Instant.parse("2026-12-06T21:00:00Z"));
    }

    @Test
    void focusAcrossMidnightIsSplitBetweenTheDays() {
        // 23:59:50 to 00:00:30 Istanbul time, with a half second at the start
        Instant from = Instant.parse("2026-12-01T20:59:49.500Z");
        Instant to = from.plusSeconds(41);

        var slices = rules.split(RacePeriod.DAILY, from, to);

        assertThat(slices).hasSize(2);
        assertThat(slices.get(0).periodStart()).isEqualTo(LocalDate.parse("2026-12-01"));
        assertThat(slices.get(1).periodStart()).isEqualTo(LocalDate.parse("2026-12-02"));
        assertThat(slices.get(0).seconds() + slices.get(1).seconds()).isEqualTo(41);
    }

    @Test
    void focusInsideOnePeriodIsOneSlice() {
        Instant from = Instant.parse("2026-12-01T10:00:00Z");

        var slices = rules.split(RacePeriod.WEEKLY, from, from.plusSeconds(20));

        assertThat(slices).containsExactly(new RaceRules.Slice(LocalDate.parse("2026-11-30"), 20));
    }
}
