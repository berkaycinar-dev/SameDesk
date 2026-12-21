package com.samedesk.backend.point;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;

/** Unit test: repository and eligibility are mocks. No Spring, no database. */
class PointServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-10T13:00:00Z");
    private static final Instant ENDED = Instant.parse("2026-11-10T12:00:00Z");
    private static final UUID ME = UUID.randomUUID();

    private final PointEventRepository events = mock(PointEventRepository.class);
    private final PointTotalsRepository totals = mock(PointTotalsRepository.class);
    private final com.samedesk.backend.realtime.UserEventPublisher userEvents =
            mock(com.samedesk.backend.realtime.UserEventPublisher.class);
    private final PointEligibility eligibility = mock(PointEligibility.class);
    private final PointProperties properties =
            new PointProperties(1, Map.of("25-5", 0, "50-10", 10, "90-15", 25), "Europe/Istanbul", 0.8);
    private final PointService service = new PointService(events, totals, eligibility, new PointRules(properties),
            properties, userEvents, Clock.fixed(NOW, ZoneOffset.UTC));

    @org.junit.jupiter.api.BeforeEach
    void zeroTotalsByDefault() {
        when(totals.total(any())).thenReturn(PointTotalsRepository.Totals.ZERO);
        when(totals.inPeriod(any(), any(), any())).thenReturn(PointTotalsRepository.Totals.ZERO);
    }

    // ---------- awarding ----------

    @Test
    void awardIsAnnouncedOnThePersonalPointsQueueWithTheNewTotals() {
        when(eligibility.isEligible(eq(ME), any(), eq(ENDED))).thenReturn(true);
        when(events.save(any(PointEvent.class))).thenAnswer(i -> i.getArgument(0));
        when(totals.total(ME)).thenReturn(new PointTotalsRepository.Totals(230, 4, 9000));
        when(totals.inPeriod(ME, PointPeriod.DAY, java.time.LocalDate.of(2026, 11, 10)))
                .thenReturn(new PointTotalsRepository.Totals(120, 2, 6000));

        service.awardFocusBlock(ME, "50-10", 3000, ENDED, 1);

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(userEvents).publish(eq(com.samedesk.backend.realtime.UserQueue.POINTS), eq(ME), eq("POINTS_AWARDED"),
                payload.capture());
        PointsAwardedEvent event = (PointsAwardedEvent) payload.getValue();
        assertThat(event.points()).isEqualTo(60);
        assertThat(event.bonusPoints()).isEqualTo(10);
        assertThat(event.kind()).isEqualTo("FOCUS_BLOCK");
        assertThat(event.earnedAt()).isEqualTo(ENDED);
        assertThat(event.totalPoints()).isEqualTo(230);
        assertThat(event.todayPoints()).isEqualTo(120);
    }

    @Test
    void nothingIsAnnouncedWithoutPoints() {
        when(eligibility.isEligible(eq(ME), any(), eq(ENDED))).thenReturn(false);

        service.awardFocusBlock(ME, "25-5", 1500, ENDED, 1);

        verify(userEvents, never()).publish(any(), any(), any(), any());
    }

    @Test
    void eligibleBlockIsSavedWithItsBreakdownAndEndTime() {
        when(eligibility.isEligible(eq(ME), any(), eq(ENDED))).thenReturn(true);
        when(events.save(any(PointEvent.class))).thenAnswer(i -> i.getArgument(0));

        Optional<PointEvent> saved = service.awardFocusBlock(ME, "50-10", 3000, ENDED, 1);

        assertThat(saved).isPresent();
        PointEvent e = saved.get();
        assertThat(e.getUserId()).isEqualTo(ME);
        assertThat(e.getKind()).isEqualTo(PointKind.FOCUS_BLOCK);
        assertThat(e.getPoints()).isEqualTo(60);
        assertThat(e.getBasePoints()).isEqualTo(50);
        assertThat(e.getBonusPoints()).isEqualTo(10);
        assertThat(e.getFocusSeconds()).isEqualTo(3000);
        assertThat(e.getPreset()).isEqualTo("50-10");
        assertThat(e.getEarnedAt()).isEqualTo(ENDED);
        assertThat(e.getCreatedAt()).isEqualTo(NOW);
        assertThat(e.getSourceKey()).isEqualTo("timer:block:1");
        // 12:00 UTC = 15:00 in Istanbul: the block counts for 10 November there
        verify(totals).add(ME, 60, 3000, java.time.LocalDate.of(2026, 11, 10), NOW);
    }

    @Test
    void blockEndingAfterMidnightInTheDayZoneCountsForTheNextDay() {
        Instant lateEnd = Instant.parse("2026-11-10T21:30:00Z"); // 00:30 on 11 November in Istanbul
        when(eligibility.isEligible(eq(ME), any(), eq(lateEnd))).thenReturn(true);
        when(events.save(any(PointEvent.class))).thenAnswer(i -> i.getArgument(0));

        service.awardFocusBlock(ME, "25-5", 1500, lateEnd, 1);

        verify(totals).add(ME, 25, 1500, java.time.LocalDate.of(2026, 11, 11), NOW);
    }

    @Test
    void userOutsideAnyRoomEarnsNothing() {
        when(eligibility.isEligible(eq(ME), any(), eq(ENDED))).thenReturn(false);

        assertThat(service.awardFocusBlock(ME, "25-5", 1500, ENDED, 1)).isEmpty();

        verify(events, never()).save(any());
        verify(totals, never()).add(any(), org.mockito.ArgumentMatchers.anyInt(), org.mockito.ArgumentMatchers.anyInt(),
                any(), any());
    }

    @Test
    void eligibilityIsAskedAboutTheBlockItselfNotNow() {
        when(eligibility.isEligible(ME, ENDED.minusSeconds(1500), ENDED)).thenReturn(false);

        service.awardFocusBlock(ME, "25-5", 1500, ENDED, 1);

        verify(eligibility).isEligible(ME, ENDED.minusSeconds(1500), ENDED); // started focus length before it ended
    }

    @Test
    void sameBlockIsCreditedOnlyOnce() {
        when(eligibility.isEligible(eq(ME), any(), eq(ENDED))).thenReturn(true);
        when(events.existsByUserIdAndKindAndSourceKey(ME, PointKind.FOCUS_BLOCK, "timer:block:1"))
                .thenReturn(true);

        assertThat(service.awardFocusBlock(ME, "25-5", 1500, ENDED, 1)).isEmpty();

        verify(events, never()).save(any());
    }

    @Test
    void retryThatSeesTheSameBlockEndAMillisecondApartIsStillTheSameBlock() {
        Instant drifted = ENDED.plusMillis(1);
        when(eligibility.isEligible(eq(ME), any(), any())).thenReturn(true);
        when(events.save(any(PointEvent.class))).thenAnswer(i -> i.getArgument(0));
        when(events.existsByUserIdAndKindAndSourceKey(ME, PointKind.FOCUS_BLOCK, "timer:block:7"))
                .thenReturn(false, true);

        assertThat(service.awardFocusBlock(ME, "25-5", 1500, ENDED, 7)).isPresent();
        assertThat(service.awardFocusBlock(ME, "25-5", 1500, drifted, 7)).isEmpty();

        verify(events, times(1)).save(any());
    }

    @Test
    void blockWorthNothingIsNotSaved() {
        PointProperties zero = new PointProperties(0, Map.of(), "UTC", 0.8);
        PointService free = new PointService(events, totals, eligibility, new PointRules(zero), zero,
                userEvents, Clock.fixed(NOW, ZoneOffset.UTC));
        when(eligibility.isEligible(eq(ME), any(), eq(ENDED))).thenReturn(true);

        assertThat(free.awardFocusBlock(ME, "25-5", 1500, ENDED, 1)).isEmpty();

        verify(events, never()).save(any());
    }

    // ---------- summary ----------

    @Test
    void summaryReadsTheRunningTotalsAndToday() {
        when(totals.total(ME)).thenReturn(new PointTotalsRepository.Totals(170, 3, 6000));
        // 13:00 UTC = 16:00 in Istanbul: today is 10 November there
        when(totals.inPeriod(ME, PointPeriod.DAY, java.time.LocalDate.of(2026, 11, 10)))
                .thenReturn(new PointTotalsRepository.Totals(60, 1, 3000));

        PointSummaryResponse res = service.summary(ME);

        assertThat(res.totalPoints()).isEqualTo(170);
        assertThat(res.todayPoints()).isEqualTo(60);
        assertThat(res.completedBlocks()).isEqualTo(3);
        assertThat(res.focusSeconds()).isEqualTo(6000);
        assertThat(res.serverTime()).isEqualTo(NOW);
        verify(events, never()).findByUserId(any(), any()); // no sum over the events (R37)
    }

    @Test
    void todayStartsAtMidnightOfTheConfiguredZone() {
        // 22:30 UTC = 01:30 on 11 Nov in Istanbul, so "today" is already the 11th there
        PointService late = new PointService(events, totals, eligibility, new PointRules(properties), properties,
                userEvents, Clock.fixed(Instant.parse("2026-11-10T22:30:00Z"), ZoneOffset.UTC));
        when(totals.total(ME)).thenReturn(PointTotalsRepository.Totals.ZERO);
        when(totals.inPeriod(any(), any(), any())).thenReturn(PointTotalsRepository.Totals.ZERO);

        late.summary(ME);

        verify(totals).inPeriod(ME, PointPeriod.DAY, java.time.LocalDate.of(2026, 11, 11));
    }

    // ---------- history ----------

    private Pageable historyPageable(int page, int size) {
        when(events.findByUserId(eq(ME), any(Pageable.class))).thenReturn(Page.empty());
        service.history(ME, page, size);
        ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
        verify(events).findByUserId(eq(ME), captor.capture());
        return captor.getValue();
    }

    @Test
    void historyIsNewestFirst() {
        Pageable p = historyPageable(2, 10);

        assertThat(p.getPageNumber()).isEqualTo(2);
        assertThat(p.getPageSize()).isEqualTo(10);
        assertThat(p.getSort().getOrderFor("earnedAt").getDirection()).isEqualTo(Sort.Direction.DESC);
        assertThat(p.getSort().getOrderFor("id").getDirection()).isEqualTo(Sort.Direction.DESC);
    }

    @Test
    void negativePageBecomesZero() {
        assertThat(historyPageable(-4, 10).getPageNumber()).isZero();
    }

    @Test
    void sizeIsClampedBetweenOneAndOneHundred() {
        assertThat(historyPageable(0, 0).getPageSize()).isEqualTo(1);
    }

    @Test
    void tooBigSizeIsClampedToOneHundred() {
        assertThat(historyPageable(0, 5000).getPageSize()).isEqualTo(100);
    }

    @Test
    void historyMapsEventsToResponses() {
        PointEvent e = new PointEvent(ME, PointKind.FOCUS_BLOCK, "timer:1", new PointRules.Award(25, 0), 1500,
                "25-5", ENDED, NOW);
        when(events.findByUserId(eq(ME), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(e), Pageable.ofSize(20), 41));

        PointEventPage page = service.history(ME, 0, 20);

        assertThat(page.items()).hasSize(1);
        assertThat(page.items().get(0).points()).isEqualTo(25);
        assertThat(page.items().get(0).earnedAt()).isEqualTo(ENDED);
        assertThat(page.totalItems()).isEqualTo(41);
        assertThat(page.totalPages()).isEqualTo(3);
        assertThat(page.size()).isEqualTo(20);
    }
}
