package com.samedesk.backend.timer;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class TimerPresetTest {

    @Test
    void theReadyMadeOnesAreNotCustom() {
        for (String id : List.of("25-5", "50-10", "90-15")) {
            assertThat(TimerPreset.of(id).custom()).as(id).isFalse();
        }
    }

    @Test
    void aCustomLengthIsReadFromItsId() {
        TimerPreset p = TimerPreset.of("45-12");

        assertThat(p.custom()).isTrue();
        assertThat(p.focusSeconds()).isEqualTo(45 * 60);
        assertThat(p.breakSeconds()).isEqualTo(12 * 60);
    }

    @Test
    void theLimitsAreInclusive() {
        assertThat(TimerPreset.find("5-1")).isPresent();
        assertThat(TimerPreset.find("180-60")).isPresent();
        for (int focus = 0; focus <= 250; focus++) {
            for (int rest = 0; rest <= 99; rest++) {
                boolean inside = focus >= TimerPreset.MIN_FOCUS && focus <= TimerPreset.MAX_FOCUS
                        && rest >= TimerPreset.MIN_BREAK && rest <= TimerPreset.MAX_BREAK;
                assertThat(TimerPreset.find(focus + "-" + rest).isPresent()).as(focus + "-" + rest).isEqualTo(inside);
            }
        }
    }

    @Test
    void anythingElseIsRefused() {
        for (String id : new String[] {null, "", "25", "025-5", "25-05", "25-5-5", "-25-5", "25 - 5", "1000-5"}) {
            assertThat(TimerPreset.find(id)).as(String.valueOf(id)).isEmpty();
        }
    }

    @Test
    void aCustomTimerRunsItsOwnPhases() {
        Instant start = Instant.parse("2026-12-01T10:00:00Z");
        TimerState timer = TimerState.idle(UUID.randomUUID());
        timer.apply(TimerCommandType.SET_PRESET, "7-2", start);
        assertThat(timer.getRemainingSeconds()).isEqualTo(7 * 60);

        timer.apply(TimerCommandType.START, null, start);
        List<TimerClock.Finished> finished = timer.settle(start.plusSeconds(7 * 60));

        assertThat(finished).extracting(TimerClock.Finished::phase).containsExactly(TimerPhase.FOCUS);
        assertThat(timer.getPhase()).isEqualTo(TimerPhase.BREAK);
        assertThat(timer.getEndsAt()).isEqualTo(start.plusSeconds(9 * 60));
    }
}
