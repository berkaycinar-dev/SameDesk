package com.samedesk.backend.race;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.room.FocusMode;
import com.samedesk.backend.room.PresenceStatus;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomVisibility;
import com.samedesk.backend.room.SessionEndReason;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

/** Unit test: repositories are mocks. No Spring, no database. */
class RaceServiceTest {

    // Tuesday 2026-12-01 13:00 in Istanbul
    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final LocalDate TODAY = LocalDate.parse("2026-12-01");
    private static final LocalDate MONDAY = LocalDate.parse("2026-11-30");
    private static final UUID ROOM = UUID.randomUUID();
    private static final UUID ME = UUID.randomUUID();
    private static final UUID OTHER = UUID.randomUUID();

    private final RaceScoreRepository scores = mock(RaceScoreRepository.class);
    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final FocusSpanRepository spans = mock(FocusSpanRepository.class);
    private final RaceRules rules = new RaceRules(new RaceProperties(1,
            Map.of("25-5", 10, "50-10", 25, "90-15", 50), 30, 10, 0.8, 300, "Europe/Istanbul"));
    private final RaceService service =
            new RaceService(scores, rooms, members, sessions, spans, mock(UserBlockService.class), rules,
                    Clock.fixed(NOW, ZoneOffset.UTC));

    // ---------- focus ----------

    @Test
    void stopwatchFocusCountsAsFocusAndAsStopwatchTime() {
        Room room = room(RoomVisibility.PUBLIC, true);
        var stretch = new RoomSession.FocusStretch(NOW.minusSeconds(20), NOW, FocusMode.STOPWATCH);

        service.recordFocus(room, ME, stretch);

        verify(scores).add(ROOM, ME, TODAY, 20, 20, 0, 0, NOW);
    }

    @Test
    void inviteRoomsAddUpTheWeek() {
        Room room = room(RoomVisibility.PRIVATE, true);
        var stretch = new RoomSession.FocusStretch(NOW.minusSeconds(20), NOW, FocusMode.POMODORO);

        service.recordFocus(room, ME, stretch);

        verify(scores).add(ROOM, ME, MONDAY, 20, 0, 0, 0, NOW);
    }

    @Test
    void roomsWithoutTheRaceWriteNothing() {
        Room room = room(RoomVisibility.PUBLIC, false);

        service.recordFocus(room, ME, new RoomSession.FocusStretch(NOW.minusSeconds(20), NOW, FocusMode.POMODORO));

        verifyNoInteractions(scores);
    }

    @Test
    void aCommitBonusRoomKeepsTheFocusAsOneSpanExtendedStretchByStretch() {
        Room room = room(RoomVisibility.PUBLIC, true);
        ReflectionTestUtils.setField(room, "commitBonusEnabled", true);
        Instant from = NOW.minusSeconds(20);
        when(spans.extend(ROOM, ME, from, NOW)).thenReturn(0, 1);

        service.recordFocus(room, ME, new RoomSession.FocusStretch(from, NOW, FocusMode.POMODORO));
        verify(spans).start(ROOM, ME, from, NOW); // nothing ended where this starts: a new span

        service.recordFocus(room, ME, new RoomSession.FocusStretch(from, NOW, FocusMode.POMODORO));
        verify(spans).start(any(), any(), any(), any()); // still only the one: the second was an extension
    }

    @Test
    void roomsWithoutTheCommitBonusKeepNoSpans() {
        service.recordFocus(room(RoomVisibility.PUBLIC, true), ME,
                new RoomSession.FocusStretch(NOW.minusSeconds(20), NOW, FocusMode.POMODORO));

        verifyNoInteractions(spans);
    }

    @Test
    void oldFocusSpansAreDeletedAfterTwoDays() {
        service.purgeOldFocusSpans();

        verify(spans).deleteEndedBefore(NOW.minus(java.time.Duration.ofDays(2)));
    }

    // ---------- pomodoros ----------

    @Test
    void aPomodoroWorkedInTheRoomEarnsItsBonusOnce() {
        Room room = room(RoomVisibility.PUBLIC, true);
        RoomSession session = focusedFor(25 * 60);

        assertThat(service.creditPomodoro(room, session, "25-5", NOW)).isTrue();
        assertThat(service.creditPomodoro(room, session, "25-5", NOW)).isFalse();

        verify(scores).add(ROOM, ME, TODAY, 0, 0, 1, 10, NOW);
        assertThat(session.getPomodoroSeconds()).isZero();
    }

    @Test
    void aPomodoroClaimedWithoutTheFocusTimeEarnsNothing() {
        Room room = room(RoomVisibility.PUBLIC, true);
        RoomSession session = focusedFor(10 * 60);

        assertThat(service.creditPomodoro(room, session, "25-5", NOW)).isFalse();
        verify(scores, never()).add(any(), any(), any(), anyLong(), anyLong(), anyInt(), anyInt(), any());
    }

    @Test
    void joiningAFewMinutesLateStillCountsThePomodoro() {
        Room room = room(RoomVisibility.PRIVATE, true);
        RoomSession session = focusedFor(21 * 60);

        assertThat(service.creditPomodoro(room, session, "25-5", NOW)).isTrue();
        verify(scores).add(ROOM, ME, MONDAY, 0, 0, 1, 10, NOW);
    }

    @Test
    void aCustomPomodoroEarnsNoBonusAndUsesUpItsFocusTime() {
        Room room = room(RoomVisibility.PUBLIC, true);
        RoomSession session = focusedFor(45 * 60);

        assertThat(service.creditPomodoro(room, session, "45-15", NOW)).isFalse();
        // The same minutes cannot then pay for a ready-made bonus.
        assertThat(service.creditPomodoro(room, session, "25-5", NOW)).isFalse();

        assertThat(session.getPomodoroSeconds()).isZero();
        verify(scores, never()).add(any(), any(), any(), anyLong(), anyLong(), anyInt(), anyInt(), any());
    }

    // ---------- clearing ----------

    @Test
    void exitingAPublicRoomClearsYourPoints() {
        service.exited(room(RoomVisibility.PUBLIC, true), ME);

        verify(scores).deleteByRoomAndUser(ROOM, ME);
    }

    @Test
    void exitingAnInviteRoomKeepsThem() {
        service.exited(room(RoomVisibility.PRIVATE, true), ME);

        verify(scores, never()).deleteByRoomAndUser(any(), any());
    }

    @Test
    void comingBackRightAfterADroppedConnectionKeepsThePoints() {
        RoomSession last = new RoomSession(ROOM, ME, NOW.minusSeconds(3600));
        last.end(SessionEndReason.TIMEOUT, NOW.minusSeconds(120));
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(last));

        service.entered(room(RoomVisibility.PUBLIC, true), ME, NOW);

        verify(scores, never()).deleteByRoomAndUser(any(), any());
    }

    @Test
    void aNewVisitLaterStartsFromZero() {
        RoomSession last = new RoomSession(ROOM, ME, NOW.minusSeconds(7200));
        last.end(SessionEndReason.TIMEOUT, NOW.minusSeconds(3600));
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(last));

        service.entered(room(RoomVisibility.PUBLIC, true), ME, NOW);

        verify(scores).deleteByRoomAndUser(ROOM, ME);
    }

    @Test
    void comingBackFromAnotherRoomWithinTheGraceKeepsThePoints() {
        RoomSession last = new RoomSession(ROOM, ME, NOW.minusSeconds(3600));
        last.end(SessionEndReason.MOVED, NOW.minusSeconds(300)); // exactly at the edge of the 300 s grace
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(last));

        service.entered(room(RoomVisibility.PUBLIC, true), ME, NOW);

        verify(scores, never()).deleteByRoomAndUser(any(), any());
    }

    @Test
    void comingBackFromAnotherRoomAfterTheGraceStartsFromZero() {
        RoomSession last = new RoomSession(ROOM, ME, NOW.minusSeconds(3600));
        last.end(SessionEndReason.MOVED, NOW.minusSeconds(301));
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(last));

        service.entered(room(RoomVisibility.PUBLIC, true), ME, NOW);

        verify(scores).deleteByRoomAndUser(ROOM, ME);
    }

    // ---------- standings ----------

    @Test
    void publicStandingsDoNotListTheKeptPointsOfSomeoneAway() {
        Room room = room(RoomVisibility.PUBLIC, true);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        var other = active(OTHER, "deniz");
        when(sessions.findActive(ROOM)).thenReturn(List.of(other));
        // ME moved to another room a moment ago: the row is kept for the grace, but ME is not inside
        when(scores.findByRoomIdAndPeriodStart(ROOM, TODAY)).thenReturn(List.of(
                new RaceScore(ROOM, ME, TODAY, 30 * 60, 0, 1, 10),
                new RaceScore(ROOM, OTHER, TODAY, 10 * 60, 0, 0, 0)));

        RaceResponse res = service.standings(OTHER, ROOM);

        assertThat(res.entries()).extracting(RaceEntryResponse::username).containsExactly("deniz");
    }

    @Test
    void publicStandingsRankThePeopleInsideBestFirst() {
        Room room = room(RoomVisibility.PUBLIC, true);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        var me = active(ME, "ben");
        var other = active(OTHER, "deniz");
        var third = active(UUID.randomUUID(), "ece");
        when(sessions.findActive(ROOM)).thenReturn(List.of(me, other, third));
        when(scores.findByRoomIdAndPeriodStart(ROOM, TODAY)).thenReturn(List.of(
                new RaceScore(ROOM, ME, TODAY, 30 * 60, 0, 1, 10),
                new RaceScore(ROOM, OTHER, TODAY, 40 * 60, 0, 0, 0)));

        RaceResponse res = service.standings(ME, ROOM);

        assertThat(res.enabled()).isTrue();
        assertThat(res.period()).isEqualTo(RacePeriod.DAILY);
        assertThat(res.resetsAt()).isEqualTo(Instant.parse("2026-12-01T21:00:00Z"));
        // equal points share the rank; more focus minutes are listed first
        assertThat(res.entries()).extracting(RaceEntryResponse::username).containsExactly("deniz", "ben", "ece");
        assertThat(res.entries()).extracting(RaceEntryResponse::points).containsExactly(40L, 40L, 0L);
        assertThat(res.entries()).extracting(RaceEntryResponse::rank).containsExactly(1, 1, 3);
        assertThat(res.entries()).extracting(RaceEntryResponse::me).containsExactly(false, true, false);
    }

    @Test
    void inviteStandingsListEveryMemberForTheWeek() {
        Room room = room(RoomVisibility.PRIVATE, true);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        when(members.existsByRoomIdAndUserId(ROOM, ME)).thenReturn(true);
        var inside = member(ME, "ben", NOW.minusSeconds(60));
        var away = member(OTHER, "deniz", null);
        when(sessions.findMemberPresence(ROOM)).thenReturn(List.of(inside, away));
        when(scores.findByRoomIdAndPeriodStart(ROOM, MONDAY)).thenReturn(List.of(
                new RaceScore(ROOM, OTHER, MONDAY, 90 * 60, 0, 1, 50)));

        RaceResponse res = service.standings(ME, ROOM);

        assertThat(res.period()).isEqualTo(RacePeriod.WEEKLY);
        assertThat(res.periodStart()).isEqualTo(MONDAY);
        assertThat(res.entries()).extracting(RaceEntryResponse::username).containsExactly("deniz", "ben");
        assertThat(res.entries().get(0).points()).isEqualTo(140);
        assertThat(res.entries().get(0).inside()).isFalse();
        assertThat(res.entries().get(1).inside()).isTrue();
    }

    @Test
    void commitsGoToTheCurrentPeriodAndCountInTheStandings() {
        Room room = room(RoomVisibility.PUBLIC, true);
        assertThat(service.creditCommit(room, ME, 5, NOW)).isEqualTo(TODAY);
        verify(scores).addCommit(ROOM, ME, TODAY, 5, NOW);

        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        var me = active(ME, "ben");
        when(sessions.findActive(ROOM)).thenReturn(List.of(me));
        RaceScore mine = new RaceScore(ROOM, ME, TODAY, 10 * 60, 0, 0, 0);
        ReflectionTestUtils.setField(mine, "commits", 2);
        ReflectionTestUtils.setField(mine, "commitPoints", 10);
        when(scores.findByRoomIdAndPeriodStart(ROOM, TODAY)).thenReturn(List.of(mine));

        RaceEntryResponse entry = service.standings(ME, ROOM).entries().get(0);

        assertThat(entry.commits()).isEqualTo(2);
        assertThat(entry.points()).isEqualTo(20); // 10 focus minutes + 2 commits x 5
    }

    @Test
    void standingsCarryTheDisplayNameAndNothingPrivate() {
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room(RoomVisibility.PUBLIC, true)));
        var named = active(ME, "ben");
        when(named.getDisplayName()).thenReturn("Ben K.");
        var ece = active(OTHER, "ece");
        when(sessions.findActive(ROOM)).thenReturn(List.of(named, ece));
        when(scores.findByRoomIdAndPeriodStart(ROOM, TODAY)).thenReturn(List.of());

        var entries = service.standings(ME, ROOM).entries();

        assertThat(entries).extracting(RaceEntryResponse::displayName).containsExactlyInAnyOrder("Ben K.", null);
        assertThat(RaceEntryResponse.class.getRecordComponents()).extracting(c -> c.getName())
                .doesNotContain("email", "bio", "workingOn");
    }

    @Test
    void aRoomWithoutTheRaceSaysSo() {
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room(RoomVisibility.PUBLIC, false)));

        RaceResponse res = service.standings(ME, ROOM);

        assertThat(res.enabled()).isFalse();
        assertThat(res.entries()).isEmpty();
    }

    @Test
    void anInviteRoomsRaceIsHiddenFromNonMembers() {
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room(RoomVisibility.PRIVATE, true)));
        when(members.existsByRoomIdAndUserId(ROOM, ME)).thenReturn(false);

        assertThatThrownBy(() -> service.standings(ME, ROOM)).isInstanceOf(NotFoundException.class);
    }

    @Test
    void cleanupDeletesPublicRowsBeforeToday() {
        when(scores.deletePublicBefore(TODAY)).thenReturn(3);

        assertThat(service.purgeOldPublicScores()).isEqualTo(3);
        verify(scores).deletePublicBefore(eq(TODAY));
    }

    // ---------- helpers ----------

    private static Room room(RoomVisibility visibility, boolean race) {
        Room room = new Room("Oda", null, visibility, visibility == RoomVisibility.PRIVATE ? "CODE2345" : null,
                6, OTHER, NOW.minusSeconds(86_400), race);
        ReflectionTestUtils.setField(room, "id", ROOM);
        return room;
    }

    private static RoomSession focusedFor(int seconds) {
        RoomSession s = new RoomSession(ROOM, ME, NOW.minusSeconds(seconds));
        s.changeStatus(PresenceStatus.FOCUS, null, null, FocusMode.POMODORO, NOW.minusSeconds(seconds));
        s.takeFocus(NOW);
        return s;
    }

    private static RoomSessionRepository.ActiveSession active(UUID userId, String username) {
        RoomSessionRepository.ActiveSession a = mock(RoomSessionRepository.ActiveSession.class);
        when(a.getUserId()).thenReturn(userId);
        when(a.getUsername()).thenReturn(username);
        return a;
    }

    private static RoomSessionRepository.MemberPresence member(UUID userId, String username, Instant startedAt) {
        RoomSessionRepository.MemberPresence m = mock(RoomSessionRepository.MemberPresence.class);
        when(m.getUserId()).thenReturn(userId);
        when(m.getUsername()).thenReturn(username);
        when(m.getStartedAt()).thenReturn(startedAt);
        return m;
    }
}
