package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.github.CommitRules.Outcome;
import com.samedesk.backend.race.FocusSpan;
import com.samedesk.backend.race.FocusSpanRepository;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.room.PresenceStatus;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomVisibility;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

/** Unit test: repositories and the race service are mocks. No Spring, no database. */
class CommitCreditServiceTest {

    // 13:00 in Istanbul
    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final LocalDate TODAY = LocalDate.parse("2026-12-01");
    private static final UUID ME = UUID.randomUUID();
    private static final String SHA = "a".repeat(40);

    private final CommitCreditRepository credits = mock(CommitCreditRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final FocusSpanRepository spans = mock(FocusSpanRepository.class);
    private final GithubLinkRepository links = mock(GithubLinkRepository.class);
    private final RaceService race = mock(RaceService.class);
    private final CommitCreditService service = new CommitCreditService(credits, sessions, rooms, members, spans, links, race,
            new CommitRules(GithubTestData.properties(true, "")), "Europe/Istanbul", Clock.fixed(NOW, ZoneOffset.UTC));

    @BeforeEach
    void linked() {
        when(links.findByIdForUpdate(ME)).thenReturn(Optional.of(new GithubLink(ME, 42L, "me", NOW)));
    }

    @Test
    void aCommitWhileFocusingInACommitRoomEarnsFivePoints() {
        Room room = room(true);
        inside(room, focusing());
        when(race.creditCommit(room, ME, 5, NOW)).thenReturn(TODAY);

        CommitCreditService.Result res = service.credit(ME, SHA, "me/repo");

        assertThat(res.outcome()).isEqualTo(Outcome.CREDITED);
        assertThat(res.points()).isEqualTo(5);
        assertThat(res.roomId()).isEqualTo(room.getId());
        ArgumentCaptor<CommitCredit> saved = ArgumentCaptor.forClass(CommitCredit.class);
        verify(credits).save(saved.capture());
        assertThat(saved.getValue().getSha()).isEqualTo(SHA);
        assertThat(saved.getValue().getPushedAt()).isEqualTo(NOW); // server time, not the commit date
    }

    @Test
    void withinTenMinutesAfterTheFocusEndedStillCounts() {
        Room room = room(true);
        inside(room, afterFocus(NOW.minusSeconds(9 * 60)));
        when(race.creditCommit(any(), any(), anyInt(), any())).thenReturn(TODAY);

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.CREDITED);
    }

    @Test
    void laterThanTheGraceDoesNotCount() {
        inside(room(true), afterFocus(NOW.minusSeconds(11 * 60)));

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_FOCUSING);
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
    }

    @Test
    void neverFocusedInTheVisitDoesNotCount() {
        inside(room(true), new RoomSession(UUID.randomUUID(), ME, NOW.minusSeconds(60)));

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_FOCUSING);
    }

    @Test
    void secondCommitWithinFiveMinutesIsTooSoon() {
        inside(room(true), focusing());
        when(credits.findFirstByUserIdOrderByPushedAtDesc(ME)).thenReturn(Optional.of(
                new CommitCredit("b".repeat(40), ME, UUID.randomUUID(), TODAY, 5, "me/repo", NOW.minusSeconds(120))));

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.TOO_SOON);
        verify(credits, never()).save(any());
    }

    @Test
    void theHundredAndFirstCommitOfTheDayDoesNotCount() {
        inside(room(true), focusing());
        // the day starts at midnight Istanbul time (21:00 UTC the day before)
        when(credits.countByUserIdAndPushedAtGreaterThanEqual(ME, Instant.parse("2026-11-30T21:00:00Z")))
                .thenReturn(100L);

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.DAILY_LIMIT);
        verify(credits, never()).save(any());
    }

    @Test
    void theSameShaCountsOnce() {
        when(credits.existsById(SHA)).thenReturn(true);

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.ALREADY_COUNTED);
        verify(sessions, never()).findByUserIdAndEndedAtIsNull(any());
    }

    @Test
    void aRoomWithoutTheCommitBonusDoesNotCount() {
        inside(room(false), focusing());

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
    }

    @Test
    void aRoomWithoutTheRaceNeverCountsACommitEvenIfTheBonusWasAskedFor() {
        // report 2, 2.3: creditCommit trusts its caller; the caller only picks rooms whose bonus (so race) is on
        Room room = new Room("Oda", null, RoomVisibility.PUBLIC, null, 8, UUID.randomUUID(), NOW, false, true);
        ReflectionTestUtils.setField(room, "id", UUID.randomUUID());
        inside(room, focusing());
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        stillInside(room);

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
    }

    @Test
    void notInsideAnyRoomDoesNotCount() {
        when(sessions.findByUserIdAndEndedAtIsNull(ME)).thenReturn(List.of());

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
    }

    @Test
    void theRoomBeingFocusedInWinsOverOneWhereFocusEndedEarlier() {
        Room ended = room(true);
        Room focusingRoom = room(true);
        RoomSession endedSession = afterFocus(NOW.minusSeconds(60));
        ReflectionTestUtils.setField(endedSession, "roomId", ended.getId());
        RoomSession focusSession = focusing();
        ReflectionTestUtils.setField(focusSession, "roomId", focusingRoom.getId());
        when(sessions.findByUserIdAndEndedAtIsNull(ME)).thenReturn(List.of(endedSession, focusSession));
        when(rooms.findById(ended.getId())).thenReturn(Optional.of(ended));
        when(rooms.findById(focusingRoom.getId())).thenReturn(Optional.of(focusingRoom));
        lockedVisitOpen(ended);
        lockedVisitOpen(focusingRoom);
        when(race.creditCommit(any(), any(), anyInt(), any())).thenReturn(TODAY);

        assertThat(service.credit(ME, SHA, "me/repo").roomId()).isEqualTo(focusingRoom.getId());
        verify(race).creditCommit(eq(focusingRoom), eq(ME), eq(5), eq(NOW));
    }

    @Test
    void anUnlinkedPersonEarnsNothing() {
        when(links.findByIdForUpdate(ME)).thenReturn(Optional.empty());
        inside(room(true), focusing());

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_LINKED);
        verify(credits, never()).save(any());
    }

    @Test
    void precheckTellsTheOutcomeWithoutSaving() {
        inside(room(true), focusing());
        assertThat(service.precheck(ME)).isEqualTo(Outcome.CREDITED);

        inside(room(true), afterFocus(NOW.minusSeconds(11 * 60)));
        assertThat(service.precheck(ME)).isEqualTo(Outcome.NOT_FOCUSING);

        verify(credits, never()).save(any());
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
    }

    // ---------- late path (GitHub events, credited at the push time) ----------

    // pushed an hour ago; GitHub's events showed it only now
    private static final Instant PUSHED = NOW.minusSeconds(3600);

    @Test
    void aLatePushDuringAFocusSpanEarnsPointsAtThePushTime() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        stillInside(room);
        when(race.creditCommit(room, ME, 5, PUSHED)).thenReturn(TODAY);

        CommitCreditService.Result res = service.creditLate(ME, SHA, "org/team-repo", PUSHED);

        assertThat(res.outcome()).isEqualTo(Outcome.CREDITED);
        assertThat(res.roomId()).isEqualTo(room.getId());
        ArgumentCaptor<CommitCredit> saved = ArgumentCaptor.forClass(CommitCredit.class);
        verify(credits).save(saved.capture());
        assertThat(saved.getValue().getPushedAt()).isEqualTo(PUSHED); // GitHub's push time, not now
        verify(sessions, never()).findByUserIdAndEndedAtIsNull(any()); // not today's state
    }

    @Test
    void aLatePushWithinTenMinutesAfterTheSpanStillCounts() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(3000), PUSHED.minusSeconds(9 * 60));
        stillInside(room);
        when(race.creditCommit(any(), any(), anyInt(), any())).thenReturn(TODAY);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.CREDITED);
    }

    @Test
    void aLatePushWithoutFocusAroundItDoesNotCount() {
        when(spans.findOverlapping(ME, PUSHED.minusSeconds(600), PUSHED)).thenReturn(List.of());

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.NOT_FOCUSING);
        verify(credits, never()).save(any());
    }

    @Test
    void aLatePushLaterThanTheGraceDoesNotCount() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(3000), PUSHED.minusSeconds(11 * 60));
        stillInside(room);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.NOT_FOCUSING);
    }

    @Test
    void aPublicRoomVisitThatEndedSinceDoesNotGetTheLatePush() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        // exited (points of a public room go with the visit): no open visit that started before the push
        when(sessions.existsByRoomIdAndUserIdAndEndedAtIsNullAndStartedAtLessThanEqual(room.getId(), ME, PUSHED))
                .thenReturn(false);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
    }

    @Test
    void aLatePushWhoseVisitEndsWhileItIsCheckedDoesNotWriteTheClearedPointsBack() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        // read without a lock the visit is still open, but the exit that clears the points commits first
        when(sessions.existsByRoomIdAndUserIdAndEndedAtIsNullAndStartedAtLessThanEqual(room.getId(), ME, PUSHED))
                .thenReturn(true);
        when(sessions.findOpenVisitStartedByForUpdate(room.getId(), ME, PUSHED)).thenReturn(List.of());

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
        verify(credits, never()).save(any());
    }

    @Test
    void aWebhookCommitWhoseVisitEndsWhileItIsCheckedDoesNotCount() {
        Room room = room(true);
        inside(room, focusing());
        when(sessions.findOpenVisitStartedByForUpdate(room.getId(), ME, NOW)).thenReturn(List.of());

        assertThat(service.credit(ME, SHA, "me/repo").outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
    }

    @Test
    void anInviteRoomMemberRemovedWhileTheLatePushIsCheckedDoesNotGetIt() {
        Room room = new Room("Ekip", null, RoomVisibility.PRIVATE, "CODE1234", 8, UUID.randomUUID(), NOW, true, true);
        ReflectionTestUtils.setField(room, "id", UUID.randomUUID());
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        when(rooms.findByIdForUpdate(room.getId())).thenReturn(Optional.of(room));
        // a member when decided, gone once the room lock (held by leave/remove) is ours
        when(members.existsByRoomIdAndUserId(room.getId(), ME)).thenReturn(true, false);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
        verify(race, never()).creditCommit(any(), any(), anyInt(), any());
    }

    @Test
    void anInviteRoomCountsTheLatePushWhileStillAMember() {
        Room room = new Room("Ekip", null, RoomVisibility.PRIVATE, "CODE1234", 8, UUID.randomUUID(), NOW, true, true);
        ReflectionTestUtils.setField(room, "id", UUID.randomUUID());
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        when(rooms.findByIdForUpdate(room.getId())).thenReturn(Optional.of(room));
        when(members.existsByRoomIdAndUserId(room.getId(), ME)).thenReturn(true);
        when(race.creditCommit(any(), any(), anyInt(), any())).thenReturn(TODAY);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.CREDITED);

        when(members.existsByRoomIdAndUserId(room.getId(), ME)).thenReturn(false);
        assertThat(service.creditLate(ME, "c".repeat(40), "org/repo", PUSHED).outcome())
                .isEqualTo(Outcome.NOT_IN_COMMIT_ROOM);
    }

    @Test
    void aLatePushRightBeforeACommitTheWebhookCountedIsTooSoon() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        stillInside(room);
        // the webhook counted another commit 2 minutes after this push
        when(credits.findFirstByUserIdAndPushedAtGreaterThanOrderByPushedAtAsc(ME, PUSHED)).thenReturn(Optional.of(
                new CommitCredit("b".repeat(40), ME, room.getId(), TODAY, 5, "me/repo", PUSHED.plusSeconds(120))));

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.TOO_SOON);
        verify(credits, never()).save(any());
    }

    @Test
    void aLatePushFarFromOtherCreditsCountsEvenIfALaterOneExists() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        stillInside(room);
        when(credits.findFirstByUserIdAndPushedAtGreaterThanOrderByPushedAtAsc(ME, PUSHED)).thenReturn(Optional.of(
                new CommitCredit("b".repeat(40), ME, room.getId(), TODAY, 5, "me/repo", PUSHED.plusSeconds(1800))));
        when(race.creditCommit(any(), any(), anyInt(), any())).thenReturn(TODAY);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.CREDITED);
    }

    @Test
    void theDailyCapOfALatePushIsTheCapOfItsOwnDay() {
        Room room = room(true);
        span(room, PUSHED.minusSeconds(600), PUSHED.plusSeconds(600));
        stillInside(room);
        when(credits.countByUserIdAndPushedAtGreaterThanEqualAndPushedAtLessThan(ME,
                Instant.parse("2026-11-30T21:00:00Z"), Instant.parse("2026-12-01T21:00:00Z"))).thenReturn(100L);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.DAILY_LIMIT);
    }

    @Test
    void aCommitTheWebhookAlreadyCountedIsNotCountedAgainLate() {
        when(credits.existsById(SHA)).thenReturn(true);

        assertThat(service.creditLate(ME, SHA, "org/repo", PUSHED).outcome()).isEqualTo(Outcome.ALREADY_COUNTED);
        verify(spans, never()).findOverlapping(any(), any(), any());
    }

    @Test
    void aPushTimeInTheFutureIsTakenAsNow() {
        Room room = room(true);
        span(room, NOW.minusSeconds(600), NOW);
        stillInside(room);
        when(race.creditCommit(any(), any(), anyInt(), any())).thenReturn(TODAY);

        service.creditLate(ME, SHA, "org/repo", NOW.plusSeconds(3600));

        verify(race).creditCommit(room, ME, 5, NOW);
    }

    // ---------- helpers ----------

    private void span(Room room, Instant from, Instant to) {
        FocusSpan span = new FocusSpan(UUID.randomUUID(), room.getId(), ME, from, to);
        when(spans.findOverlapping(eq(ME), any(), any())).thenReturn(List.of(span));
        when(rooms.findById(room.getId())).thenReturn(Optional.of(room));
    }

    private void stillInside(Room room) {
        when(sessions.existsByRoomIdAndUserIdAndEndedAtIsNullAndStartedAtLessThanEqual(eq(room.getId()), eq(ME), any()))
                .thenReturn(true);
        lockedVisitOpen(room);
    }

    /** The re-check under the session lock, just before the points are written, still finds the visit. */
    private void lockedVisitOpen(Room room) {
        when(sessions.findOpenVisitStartedByForUpdate(eq(room.getId()), eq(ME), any()))
                .thenReturn(List.of(new RoomSession(room.getId(), ME, NOW.minusSeconds(7200))));
    }

    private void inside(Room room, RoomSession session) {
        ReflectionTestUtils.setField(session, "roomId", room.getId());
        when(sessions.findByUserIdAndEndedAtIsNull(ME)).thenReturn(List.of(session));
        when(rooms.findById(room.getId())).thenReturn(Optional.of(room));
        lockedVisitOpen(room);
    }

    private static RoomSession focusing() {
        RoomSession s = new RoomSession(UUID.randomUUID(), ME, NOW.minusSeconds(1800));
        s.changeStatus(PresenceStatus.FOCUS, null, null, NOW.minusSeconds(1500));
        return s;
    }

    private static RoomSession afterFocus(Instant focusEnded) {
        RoomSession s = new RoomSession(UUID.randomUUID(), ME, focusEnded.minusSeconds(1800));
        s.changeStatus(PresenceStatus.FOCUS, null, null, focusEnded.minusSeconds(1500));
        s.changeStatus(PresenceStatus.IDLE, null, null, focusEnded);
        assertThat(s.getFocusEndedAt()).isEqualTo(focusEnded);
        return s;
    }

    private static Room room(boolean commitBonus) {
        Room room = new Room("Oda", null, RoomVisibility.PUBLIC, null, 8, UUID.randomUUID(), NOW, true, commitBonus);
        ReflectionTestUtils.setField(room, "id", UUID.randomUUID());
        return room;
    }
}
