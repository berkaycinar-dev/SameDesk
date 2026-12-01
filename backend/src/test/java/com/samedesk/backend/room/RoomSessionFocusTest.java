package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Race focus counting on the session entity. */
class RoomSessionFocusTest {

    private static final Instant T0 = Instant.parse("2026-12-01T10:00:00Z");

    private final RoomSession session = new RoomSession(UUID.randomUUID(), UUID.randomUUID(), T0);

    @Test
    void nothingIsCountedOutsideFocus() {
        session.changeStatus(PresenceStatus.BREAK, null, null, T0);

        assertThat(session.takeFocus(T0.plusSeconds(60))).isNull();
    }

    @Test
    void focusIsCountedInWholeSecondsAndTheRestWaits() {
        session.changeStatus(PresenceStatus.FOCUS, null, null, FocusMode.POMODORO, T0);

        RoomSession.FocusStretch first = session.takeFocus(T0.plusMillis(20_700));
        RoomSession.FocusStretch second = session.takeFocus(T0.plusMillis(40_400));

        assertThat(first.seconds()).isEqualTo(20);
        assertThat(second.from()).isEqualTo(T0.plusSeconds(20));
        assertThat(second.seconds()).isEqualTo(20);
        assertThat(session.getPomodoroSeconds()).isEqualTo(40);
    }

    @Test
    void stopwatchTimeDoesNotCountTowardsAPomodoro() {
        session.changeStatus(PresenceStatus.FOCUS, null, null, FocusMode.STOPWATCH, T0);

        RoomSession.FocusStretch stretch = session.takeFocus(T0.plusSeconds(600));

        assertThat(stretch.mode()).isEqualTo(FocusMode.STOPWATCH);
        assertThat(session.getPomodoroSeconds()).isZero();
    }

    @Test
    void leavingFocusClearsTheMarkAndComingBackStartsAgain() {
        session.changeStatus(PresenceStatus.FOCUS, null, null, T0);
        session.takeFocus(T0.plusSeconds(30));
        session.changeStatus(PresenceStatus.IDLE, null, null, T0.plusSeconds(30));

        assertThat(session.getFocusCountedAt()).isNull();
        assertThat(session.getFocusMode()).isNull();

        session.changeStatus(PresenceStatus.FOCUS, null, null, T0.plusSeconds(300));
        assertThat(session.takeFocus(T0.plusSeconds(310)).seconds()).isEqualTo(10);
    }

    @Test
    void switchingTimerDuringFocusKeepsTheMark() {
        session.changeStatus(PresenceStatus.FOCUS, null, null, FocusMode.POMODORO, T0);
        session.takeFocus(T0.plusSeconds(10));
        session.changeStatus(PresenceStatus.FOCUS, null, null, FocusMode.STOPWATCH, T0.plusSeconds(10));

        RoomSession.FocusStretch stretch = session.takeFocus(T0.plusSeconds(25));

        assertThat(stretch.from()).isEqualTo(T0.plusSeconds(10));
        assertThat(stretch.mode()).isEqualTo(FocusMode.STOPWATCH);
    }

    @Test
    void aClosedSessionCountsNothing() {
        session.changeStatus(PresenceStatus.FOCUS, null, null, T0);
        session.end(SessionEndReason.EXIT, T0.plusSeconds(60));

        assertThat(session.takeFocus(T0.plusSeconds(120))).isNull();
    }
}
