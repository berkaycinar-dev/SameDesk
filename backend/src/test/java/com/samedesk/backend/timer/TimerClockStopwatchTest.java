package com.samedesk.backend.timer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Stopwatch mode of the timer rules (W12) and SET_MODE. Pure: no Spring, no database. */
class TimerClockStopwatchTest {

    private static final Instant T0 = Instant.parse("2026-12-15T10:00:00Z");

    private final TimerState timer = TimerState.idle(UUID.randomUUID());

    private static void assertCode(Runnable action, String code) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(BusinessRuleException.class,
                e -> assertThat(e.getCode()).isEqualTo(code));
    }

    private void stopwatch() {
        timer.apply(TimerCommandType.SET_MODE, null, TimerMode.STOPWATCH, T0);
    }

    @Test
    void setModeSwitchesToAnIdleStopwatch() {
        timer.apply(TimerCommandType.START, null, T0);

        TimerClock.Change change = timer.apply(TimerCommandType.SET_MODE, null, TimerMode.STOPWATCH, T0.plusSeconds(60));

        assertThat(change).isEqualTo(TimerClock.Change.RESET);
        assertThat(timer.getMode()).isEqualTo(TimerMode.STOPWATCH);
        assertThat(timer.getStatus()).isEqualTo(TimerStatus.IDLE);
        assertThat(timer.getEndsAt()).isNull();
        assertThat(timer.elapsedAt(T0.plusSeconds(60))).isZero();
        assertThat(timer.getVersion()).isEqualTo(2);
    }

    @Test
    void setModeWithoutAModeIsRefusedAndChangesNothing() {
        assertCode(() -> timer.apply(TimerCommandType.SET_MODE, null, null, T0), "INVALID_TIMER_MODE");
        assertThat(timer.getMode()).isEqualTo(TimerMode.POMODORO);
        assertThat(timer.getVersion()).isZero();
    }

    @Test
    void stopwatchCountsUpAndKeepsTheTimeWhenPaused() {
        stopwatch();
        timer.apply(TimerCommandType.START, null, T0);
        assertThat(timer.getStartedAt()).isEqualTo(T0);
        assertThat(timer.elapsedAt(T0.plusSeconds(125))).isEqualTo(125);

        TimerClock.Change paused = timer.apply(TimerCommandType.PAUSE, null, T0.plusSeconds(125));
        assertThat(paused).isEqualTo(TimerClock.Change.PAUSED);
        assertThat(timer.getStartedAt()).isNull();
        assertThat(timer.elapsedAt(T0.plusSeconds(999))).isEqualTo(125);

        timer.apply(TimerCommandType.RESUME, null, T0.plusSeconds(200));
        assertThat(timer.elapsedAt(T0.plusSeconds(260))).isEqualTo(185);
        assertThat(timer.remainingAt(T0.plusSeconds(260))).isEqualTo(1500); // no end: the preset's focus length
    }

    @Test
    void skipIsTheBreakThatKeepsTheTimeAndSkipAgainRunsOn() {
        stopwatch();
        timer.apply(TimerCommandType.START, null, T0);

        TimerClock.Change toBreak = timer.apply(TimerCommandType.SKIP, null, T0.plusSeconds(600));
        assertThat(toBreak).isEqualTo(TimerClock.Change.PAUSED);
        assertThat(timer.getPhase()).isEqualTo(TimerPhase.BREAK);
        assertThat(timer.getStatus()).isEqualTo(TimerStatus.PAUSED);
        assertThat(timer.elapsedAt(T0.plusSeconds(900))).isEqualTo(600);

        TimerClock.Change back = timer.apply(TimerCommandType.SKIP, null, T0.plusSeconds(900));
        assertThat(back).isEqualTo(TimerClock.Change.STARTED);
        assertThat(timer.getPhase()).isEqualTo(TimerPhase.FOCUS);
        assertThat(timer.elapsedAt(T0.plusSeconds(960))).isEqualTo(660);
    }

    @Test
    void resumeFromTheBreakGoesBackToFocus() {
        stopwatch();
        timer.apply(TimerCommandType.START, null, T0);
        timer.apply(TimerCommandType.SKIP, null, T0.plusSeconds(60));

        timer.apply(TimerCommandType.RESUME, null, T0.plusSeconds(120));

        assertThat(timer.getPhase()).isEqualTo(TimerPhase.FOCUS);
        assertThat(timer.getStatus()).isEqualTo(TimerStatus.RUNNING);
    }

    @Test
    void wrongCommandsForTheStatusAreRefused() {
        stopwatch();
        assertCode(() -> timer.apply(TimerCommandType.PAUSE, null, T0), "INVALID_TIMER_TRANSITION");
        assertCode(() -> timer.apply(TimerCommandType.SKIP, null, T0), "INVALID_TIMER_TRANSITION");
        assertCode(() -> timer.apply(TimerCommandType.RESUME, null, T0), "INVALID_TIMER_TRANSITION");
        timer.apply(TimerCommandType.START, null, T0);
        assertCode(() -> timer.apply(TimerCommandType.START, null, T0), "INVALID_TIMER_TRANSITION");
    }

    @Test
    void resetClearsTheTimeButKeepsTheMode() {
        stopwatch();
        timer.apply(TimerCommandType.START, null, T0);
        timer.apply(TimerCommandType.RESET, null, T0.plusSeconds(300));

        assertThat(timer.getMode()).isEqualTo(TimerMode.STOPWATCH);
        assertThat(timer.getStatus()).isEqualTo(TimerStatus.IDLE);
        assertThat(timer.elapsedAt(T0.plusSeconds(400))).isZero();
    }

    @Test
    void aForgottenRunStopsAtTheLimit() {
        stopwatch();
        timer.apply(TimerCommandType.START, null, T0);
        long before = timer.getVersion();

        assertThat(timer.settle(T0.plus(TimerClock.MAX_STOPWATCH_RUN).minusSeconds(1))).isEmpty();
        assertThat(timer.getVersion()).isEqualTo(before);

        assertThat(timer.settle(T0.plusSeconds(10 * 3600))).isEmpty();
        assertThat(timer.getVersion()).isEqualTo(before + 1);
        assertThat(timer.getStatus()).isEqualTo(TimerStatus.PAUSED);
        assertThat(timer.elapsedAt(T0.plusSeconds(10 * 3600))).isEqualTo((int) TimerClock.MAX_STOPWATCH_RUN.getSeconds());
    }

    @Test
    void backToPomodoroIsAFreshFocusBlock() {
        stopwatch();
        timer.apply(TimerCommandType.START, null, T0);
        timer.apply(TimerCommandType.SET_MODE, null, TimerMode.POMODORO, T0.plusSeconds(90));

        assertThat(timer.getMode()).isEqualTo(TimerMode.POMODORO);
        assertThat(timer.getStartedAt()).isNull();
        assertThat(timer.getElapsedSeconds()).isZero();
        assertThat(timer.remainingAt(T0.plusSeconds(90))).isEqualTo(1500);
    }
}
