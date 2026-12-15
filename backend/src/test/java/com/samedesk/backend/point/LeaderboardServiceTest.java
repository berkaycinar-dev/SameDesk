package com.samedesk.backend.point;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Unit test: the totals repository is a mock. Periods, ranks and paging. */
class LeaderboardServiceTest {

    // Wednesday 2026-11-11 16:00 in Istanbul
    private static final Instant NOW = Instant.parse("2026-11-11T13:00:00Z");
    private static final UUID ME = UUID.randomUUID();

    private final PointTotalsRepository totals = mock(PointTotalsRepository.class);
    private final PointProperties properties = new PointProperties(1, Map.of(), "Europe/Istanbul", 0.8);
    private final LeaderboardService service = new LeaderboardService(totals, properties, Clock.fixed(NOW, ZoneOffset.UTC));

    private static PointTotalsRepository.Row row(UUID id, long points) {
        return new PointTotalsRepository.Row(id, "u" + points, null, points, 1, 60);
    }

    @Test
    void weekIsTheDefaultAndStartsOnMondayInTheDayZone() {
        LeaderboardResponse res = service.leaderboard(ME, null, 0, 20);

        assertThat(res.period()).isEqualTo("WEEK");
        assertThat(res.periodStart()).isEqualTo(LocalDate.of(2026, 11, 9));
        assertThat(res.resetsAt()).isEqualTo(Instant.parse("2026-11-15T21:00:00Z")); // Monday 16th, 00:00 Istanbul
        assertThat(res.serverTime()).isEqualTo(NOW);
    }

    @Test
    void periodNameIsCaseInsensitive() {
        assertThat(service.leaderboard(ME, "day", 0, 20).periodStart()).isEqualTo(LocalDate.of(2026, 11, 11));
        assertThat(service.leaderboard(ME, "Month", 0, 20).periodStart()).isEqualTo(LocalDate.of(2026, 11, 1));
        LeaderboardResponse all = service.leaderboard(ME, "ALL", 0, 20);
        assertThat(all.period()).isEqualTo("ALL");
        assertThat(all.periodStart()).isNull();
        assertThat(all.resetsAt()).isNull();
    }

    @Test
    void unknownPeriodIsBadRequest() {
        assertThatThrownBy(() -> service.leaderboard(ME, "year", 0, 20))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400");
    }

    @Test
    void equalPointsShareARankAndTheNextRankSkips() {
        LocalDate week = LocalDate.of(2026, 11, 9);
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID c = UUID.randomUUID();
        when(totals.count(PointPeriod.WEEK, week)).thenReturn(3L);
        when(totals.page(PointPeriod.WEEK, week, 0, 20)).thenReturn(List.of(row(a, 300), row(b, 300), row(c, 100)));
        when(totals.countAbove(PointPeriod.WEEK, week, 300)).thenReturn(0L);

        LeaderboardResponse res = service.leaderboard(ME, "week", 0, 20);

        assertThat(res.items()).extracting(LeaderboardEntry::rank).containsExactly(1L, 1L, 3L);
        assertThat(res.totalItems()).isEqualTo(3);
        assertThat(res.totalPages()).isEqualTo(1);
    }

    @Test
    void firstRankOfALaterPageIsCounted() {
        LocalDate week = LocalDate.of(2026, 11, 9);
        UUID b = UUID.randomUUID();
        UUID c = UUID.randomUUID();
        when(totals.count(PointPeriod.WEEK, week)).thenReturn(5L);
        when(totals.page(PointPeriod.WEEK, week, 2, 2)).thenReturn(List.of(row(b, 300), row(c, 100)));
        when(totals.countAbove(PointPeriod.WEEK, week, 300)).thenReturn(1L); // one person above, one tied on page 0

        LeaderboardResponse res = service.leaderboard(ME, "week", 1, 2);

        assertThat(res.items()).extracting(LeaderboardEntry::rank).containsExactly(2L, 4L);
        assertThat(res.totalPages()).isEqualTo(3);
    }

    @Test
    void mineIsReturnedEvenWhenNotOnThePage() {
        LocalDate week = LocalDate.of(2026, 11, 9);
        when(totals.count(PointPeriod.WEEK, week)).thenReturn(50L);
        when(totals.page(any(), any(), anyInt(), anyInt())).thenReturn(List.of());
        when(totals.find(PointPeriod.WEEK, week, ME)).thenReturn(Optional.of(row(ME, 40)));
        when(totals.countAbove(PointPeriod.WEEK, week, 40)).thenReturn(41L);

        LeaderboardResponse res = service.leaderboard(ME, "week", 0, 20);

        assertThat(res.mine()).isNotNull();
        assertThat(res.mine().rank()).isEqualTo(42);
        assertThat(res.mine().me()).isTrue();
    }

    @Test
    void mineIsNullWithoutPoints() {
        when(totals.find(any(), any(), eq(ME))).thenReturn(Optional.empty());

        assertThat(service.leaderboard(ME, "week", 0, 20).mine()).isNull();
    }

    @Test
    void pagePastTheEndIsEmptyWithoutAQuery() {
        LocalDate week = LocalDate.of(2026, 11, 9);
        when(totals.count(PointPeriod.WEEK, week)).thenReturn(3L);

        assertThat(service.leaderboard(ME, "week", 5, 20).items()).isEmpty();
        verify(totals, never()).page(any(), any(), anyInt(), anyInt());
        verify(totals, never()).countAbove(any(), any(), anyLong());
    }

    @Test
    void sizeAndPageAreClamped() {
        LeaderboardResponse res = service.leaderboard(ME, "week", -3, 5000);

        assertThat(res.page()).isZero();
        assertThat(res.size()).isEqualTo(100);
    }
}
