package com.samedesk.backend.stats;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.sql.Date;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class FocusStatsRulesTest {

    private static final UUID ME = UUID.randomUUID();
    private static final LocalDate D = LocalDate.of(2026, 12, 10);

    @Test
    void aStretchOverMidnightIsSplitIntoItsIstanbulDays() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        FocusDays days = new FocusDays(jdbc, Clock.fixed(Instant.parse("2026-12-11T00:00:00Z"), ZoneOffset.UTC),
                "Europe/Istanbul");
        // 20:50Z - 21:10Z = 23:50 - 00:10 in Istanbul (UTC+3)
        days.add(ME, Instant.parse("2026-12-10T20:50:00Z"), Instant.parse("2026-12-10T21:10:00Z"));
        verify(jdbc).update(anyString(), eq(ME), eq(Date.valueOf(D)), eq(600), any(), eq(ME), eq(180));
        verify(jdbc).update(anyString(), eq(ME), eq(Date.valueOf(D.plusDays(1))), eq(600), any(), eq(ME), eq(180));

        JdbcTemplate idle = mock(JdbcTemplate.class);
        new FocusDays(idle, Clock.systemUTC(), "Europe/Istanbul").add(ME, Instant.EPOCH, Instant.EPOCH);
        verify(idle, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void streaksAndTiers() {
        List<LocalDate> active = List.of(D.minusDays(10), D.minusDays(9), D.minusDays(2), D.minusDays(1));
        assertThat(FocusStatsService.longestStreak(active)).isEqualTo(2);
        assertThat(FocusStatsService.currentStreak(active, D)).isEqualTo(2); // today not yet: up to yesterday
        assertThat(FocusStatsService.currentStreak(active, D.plusDays(1))).isZero();
        assertThat(FocusStatsService.longestStreak(List.of())).isZero();
        List<Integer> steps = List.of(3, 7, 30, 100);
        assertThat(FocusStatsService.tierOf(steps, 2)).isEqualTo(-1);
        assertThat(FocusStatsService.tierOf(steps, 7)).isEqualTo(1);
        assertThat(FocusStatsService.tierOf(steps, 1000)).isEqualTo(3);
    }
}
