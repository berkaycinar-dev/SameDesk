package com.samedesk.backend.point;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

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
