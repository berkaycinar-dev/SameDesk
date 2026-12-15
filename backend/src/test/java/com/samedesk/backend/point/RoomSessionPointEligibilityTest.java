package com.samedesk.backend.point;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.samedesk.backend.room.PresenceStatus;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.SessionEndReason;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class RoomSessionPointEligibilityTest {

    private static final UUID ME = UUID.randomUUID();
    private static final Instant TO = Instant.parse("2026-11-10T12:00:00Z");
    private static final Instant FROM = TO.minusSeconds(5400); // a 90-minute block

    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final RoomSessionPointEligibility eligibility = new RoomSessionPointEligibility(sessions,
            new PointProperties(1, Map.of(), "UTC", 0.8));

    @Test
    void eligibleWhenInsideForTheWholeBlock() {
        stubVisits(open(FROM.minusSeconds(600)));

        assertThat(eligibility.isEligible(ME, FROM, TO)).isTrue();
    }

    @Test
    void notEligibleWhenNoVisitOverlapsTheBlock() {
        stubVisits();

        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    @Test
    void walkingInAtTheLastMinuteEarnsNothing() {
        stubVisits(open(TO.minusSeconds(60)));

        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    @Test
    void joiningAFewMinutesLateStillCounts() {
        stubVisits(open(FROM.plusSeconds(1080))); // 72 of 90 minutes inside: exactly 80%

        assertThat(eligibility.isEligible(ME, FROM, TO)).isTrue();
    }

    @Test
    void justUnderTheShareIsNotEnough() {
        stubVisits(open(FROM.plusSeconds(1081)));

        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    @Test
    void severalVisitsAddUp() {
        // 40 + 40 minutes inside, a 10-minute gap between them
        stubVisits(ended(FROM, FROM.plusSeconds(2400)), ended(FROM.plusSeconds(3000), TO));

        assertThat(eligibility.isEligible(ME, FROM, TO)).isTrue();
    }

    @Test
    void overlappingVisitsAreNotCountedTwice() {
        // two rooms open at the same time (before V14), both covering the same 45 minutes
        stubVisits(ended(FROM, FROM.plusSeconds(2700)), ended(FROM, FROM.plusSeconds(2700)));

        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    @Test
    void secondsInsideAreClippedToTheBlock() {
        List<RoomSession> visits = List.of(
                ended(FROM.minusSeconds(3600), FROM.plusSeconds(600)),   // 600 inside the block
                ended(FROM.plusSeconds(300), FROM.plusSeconds(900)),     // 300 new (600..900)
                open(TO.minusSeconds(100)));                             // 100, open: up to the end
        assertThat(RoomSessionPointEligibility.secondsInside(visits, FROM, TO)).isEqualTo(1000);
    }

    // ---------- H8: at the desk ----------

    @Test
    void markedAwayForMostOfTheBlockEarnsNothing() {
        RoomSession s = open(FROM.minusSeconds(600));
        s.changeStatus(PresenceStatus.AWAY, null, null, FROM.plusSeconds(600));
        s.changeStatus(PresenceStatus.FOCUS, null, null, FROM.plusSeconds(3600)); // 50 of 90 minutes away
        stubVisits(s);

        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    @Test
    void aShortAbsenceStillCounts() {
        RoomSession s = open(FROM.minusSeconds(600));
        s.changeStatus(PresenceStatus.BREAK, null, null, FROM.plusSeconds(600));
        s.changeStatus(PresenceStatus.FOCUS, null, null, FROM.plusSeconds(1080)); // 8 minutes at a break spot
        stubVisits(s);

        assertThat(eligibility.isEligible(ME, FROM, TO)).isTrue();
    }

    @Test
    void theAbsenceStillRunningCountsUpToTheEndOfTheBlock() {
        RoomSession s = open(FROM.minusSeconds(600));
        s.changeStatus(PresenceStatus.AWAY, null, null, TO.minusSeconds(1200)); // away for the last 20 minutes
        stubVisits(s);

        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    @Test
    void anAbsenceThatEndedWithTheVisitIsKept() {
        RoomSession s = open(FROM);
        s.changeStatus(PresenceStatus.AWAY, null, null, FROM.plusSeconds(1800));
        s.end(SessionEndReason.TIMEOUT, FROM.plusSeconds(3600));

        assertThat(s.getAbsences()).singleElement().satisfies(a -> {
            assertThat(a.getStartedAt()).isEqualTo(FROM.plusSeconds(1800));
            assertThat(a.getEndedAt()).isEqualTo(FROM.plusSeconds(3600));
        });
        assertThat(RoomSessionPointEligibility.secondsCovered(
                RoomSessionPointEligibility.atDesk(List.of(s), TO), FROM, TO)).isEqualTo(1800);
    }

    @Test
    void awayThenBreakAreTwoAbsencesAndIdleIsAtTheDesk() {
        RoomSession s = open(FROM);
        s.changeStatus(PresenceStatus.AWAY, null, null, FROM.plusSeconds(100));
        s.changeStatus(PresenceStatus.BREAK, null, null, FROM.plusSeconds(200));
        s.changeStatus(PresenceStatus.IDLE, null, null, FROM.plusSeconds(400));

        assertThat(s.getAbsences()).hasSize(2);
        assertThat(RoomSessionPointEligibility.secondsCovered(
                RoomSessionPointEligibility.atDesk(List.of(s), TO), FROM, TO)).isEqualTo(5400 - 300);
    }

    @Test
    void withTheDeskRuleOffOnlyBeingInsideCounts() {
        RoomSessionPointEligibility roomOnly = new RoomSessionPointEligibility(sessions,
                new PointProperties(1, Map.of(), "UTC", 0.8), false);
        RoomSession s = open(FROM.minusSeconds(600));
        s.changeStatus(PresenceStatus.AWAY, null, null, FROM);
        stubVisits(s);

        assertThat(roomOnly.isEligible(ME, FROM, TO)).isTrue();
        assertThat(eligibility.isEligible(ME, FROM, TO)).isFalse();
    }

    private void stubVisits(RoomSession... visits) {
        when(sessions.findOverlapping(ME, FROM, TO)).thenReturn(List.of(visits));
    }

    private static RoomSession open(Instant startedAt) {
        return new RoomSession(UUID.randomUUID(), ME, startedAt);
    }

    private static RoomSession ended(Instant startedAt, Instant endedAt) {
        RoomSession s = open(startedAt);
        s.end(SessionEndReason.EXIT, endedAt);
        return s;
    }
}
