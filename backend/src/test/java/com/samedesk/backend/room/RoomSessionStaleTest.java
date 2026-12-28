package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.github.GithubInstallationService;
import com.samedesk.backend.github.GithubLinkRepository;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.stats.FocusDays;
import java.lang.reflect.Method;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.transaction.annotation.Transactional;

/**
 * A stopwatch left running must not count forever: a session whose heartbeats stopped is closed at its last
 * heartbeat even before the sweeper runs, and one uninterrupted focus stretch counts at most the cap.
 * Timeout 60 s, cap 240 min (the defaults).
 */
class RoomSessionStaleTest {

    private static final Instant NOW = Instant.parse("2026-12-05T10:00:00Z");
    private static final UUID ME = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final RaceService race = mock(RaceService.class);
    private final FocusDays focusDays = mock(FocusDays.class);
    private final RoomSessionService service = new RoomSessionService(rooms, members, sessions, mock(RoomBanRepository.class),
            mock(UserBlockService.class), race, focusDays,
            mock(GithubLinkRepository.class), mock(GithubInstallationService.class),
            mock(EmailVerificationGate.class), Clock.fixed(NOW, ZoneOffset.UTC), 60, 240);
    private final Room room = room();

    // ---------- stale session (heartbeats stopped, sweeper has not run: server asleep or restarting) ----------

    @Test
    void aHeartbeatAfterTheTimeoutClosesTheSessionAtTheLastHeartbeatAndCountsNoGap() {
        // stopwatch started 10:00 yesterday, last heartbeat 10:20, then the laptop slept until now
        RoomSession open = focusing(NOW.minus(Duration.ofHours(24)), FocusMode.STOPWATCH);
        open.takeFocus(NOW.minus(Duration.ofHours(24)).plusSeconds(20 * 60 - 20));
        open.touch(NOW.minus(Duration.ofHours(24)).plusSeconds(20 * 60));
        stubOpen(open);

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_NOT_FOUND"));

        assertThat(open.isOpen()).isFalse();
        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.TIMEOUT);
        assertThat(open.getEndedAt()).isEqualTo(NOW.minus(Duration.ofHours(24)).plusSeconds(20 * 60));
        assertThat(open.getStatus()).isEqualTo(PresenceStatus.IDLE);
        assertThat(open.getFocusMode()).isNull();
        // only the 20 s up to the last heartbeat, not the 24 hours since
        ArgumentCaptor<RoomSession.FocusStretch> stretch = ArgumentCaptor.forClass(RoomSession.FocusStretch.class);
        verify(race).recordFocus(eq(room), eq(ME), stretch.capture());
        assertThat(stretch.getValue().seconds()).isEqualTo(20);
        assertThat(stretch.getValue().to()).isEqualTo(open.getEndedAt());
        // the profile's daily summary gets the same 20 s (Y9)
        verify(focusDays).add(ME, stretch.getValue().from(), stretch.getValue().to());
    }

    @Test
    void theClosingIsKeptWhenTheHeartbeatAnswersSessionNotFound() throws NoSuchMethodException {
        for (String name : List.of("heartbeat", "changeStatus")) {
            Method m = name.equals("heartbeat")
                    ? RoomSessionService.class.getMethod(name, UUID.class, UUID.class)
                    : RoomSessionService.class.getMethod(name, UUID.class, UUID.class, ChangeStatusRequest.class);
            assertThat(m.getAnnotation(Transactional.class).noRollbackFor()).contains(NotFoundException.class);
        }
    }

    @Test
    void aStatusChangeOnAStaleSessionIsSessionNotFound() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = focusing(NOW.minusSeconds(3600), FocusMode.STOPWATCH);
        stubOpen(open);

        assertThatThrownBy(() -> service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.IDLE, null, null)))
                .isInstanceOf(NotFoundException.class);
        assertThat(open.getEndedAt()).isEqualTo(NOW.minusSeconds(3600));
    }

    @Test
    void enteringAgainAfterTheTimeoutStartsANewSessionInsteadOfReopeningTheOldOne() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        RoomSession old = focusing(NOW.minus(Duration.ofHours(30)), FocusMode.STOPWATCH);
        old.takeSeat(1);
        stubOpen(old);
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        RoomSessionResponse res = service.enter(ME, ROOM);

        assertThat(old.isOpen()).isFalse();
        assertThat(res.startedAt()).isEqualTo(NOW);
        InOrder order = inOrder(sessions);
        order.verify(sessions).flush(); // the old row is closed before the new one is inserted (one open per room)
        order.verify(sessions).save(any(RoomSession.class));
    }

    @Test
    void exitOnAStaleSessionClosesItAsTimeoutWithoutCountingTheGap() {
        RoomSession open = focusing(NOW.minus(Duration.ofHours(5)), FocusMode.STOPWATCH);
        stubOpen(open);

        service.exit(ME, ROOM);

        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.TIMEOUT);
        assertThat(open.getEndedAt()).isEqualTo(NOW.minus(Duration.ofHours(5)));
        verify(race, never()).exited(any(), any());
    }

    @Test
    void aHeartbeatJustInsideTheTimeoutKeepsTheSession() {
        RoomSession open = focusing(NOW.minusSeconds(59), FocusMode.STOPWATCH);
        stubOpen(open);

        service.heartbeat(ME, ROOM);

        assertThat(open.isOpen()).isTrue();
        assertThat(open.getLastSeenAt()).isEqualTo(NOW);
    }

    // ---------- focus cap (forgotten tab keeps sending heartbeats) ----------

    @Test
    void focusLongerThanTheCapIsEndedByTheServerAndNotCountedPastIt() {
        RoomSession open = focusing(NOW.minus(Duration.ofHours(6)), FocusMode.STOPWATCH);
        // heartbeats every 20 s: counted up to 20 s ago, last seen 20 s ago
        open.takeFocus(NOW.minusSeconds(20));
        open.touch(NOW.minusSeconds(20));
        stubOpen(open);

        service.heartbeat(ME, ROOM);

        assertThat(open.isOpen()).isTrue(); // still in the room (the tab is open)
        assertThat(open.getStatus()).isEqualTo(PresenceStatus.IDLE);
        assertThat(open.getStatusSince()).isEqualTo(NOW.minus(Duration.ofHours(2)));
        assertThat(open.getFocusEndedAt()).isEqualTo(NOW.minus(Duration.ofHours(2)));
        // what was already counted past the cap stays (older heartbeats); nothing more is added
        verify(race, never()).recordFocus(any(), any(), any());
    }

    @Test
    void theHeartbeatThatCrossesTheCapCountsOnlyUpToTheCap() {
        Instant start = NOW.minus(Duration.ofMinutes(240)).minusSeconds(10);
        RoomSession open = focusing(start, FocusMode.STOPWATCH);
        open.takeFocus(NOW.minusSeconds(30));
        open.touch(NOW.minusSeconds(30));
        stubOpen(open);

        service.heartbeat(ME, ROOM);

        ArgumentCaptor<RoomSession.FocusStretch> stretch = ArgumentCaptor.forClass(RoomSession.FocusStretch.class);
        verify(race).recordFocus(eq(room), eq(ME), stretch.capture());
        assertThat(stretch.getValue().to()).isEqualTo(start.plus(Duration.ofMinutes(240)));
        assertThat(stretch.getValue().seconds()).isEqualTo(20);
        assertThat(open.getStatus()).isEqualTo(PresenceStatus.IDLE);
    }

    @Test
    void startingFocusAgainAfterTheCapBeginsANewStretch() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = focusing(NOW.minus(Duration.ofHours(5)), FocusMode.STOPWATCH);
        open.takeFocus(NOW.minusSeconds(10));
        open.touch(NOW.minusSeconds(10));
        stubOpen(open);

        service.changeStatus(ME, ROOM,
                new ChangeStatusRequest(PresenceStatus.FOCUS, null, null, null, FocusMode.STOPWATCH, null));

        assertThat(open.getStatus()).isEqualTo(PresenceStatus.FOCUS);
        assertThat(open.getStatusSince()).isEqualTo(NOW);
        assertThat(open.getFocusCountedAt()).isEqualTo(NOW);
    }

    @Test
    void focusUnderTheCapIsCountedAsBefore() {
        RoomSession open = focusing(NOW.minus(Duration.ofHours(3)), FocusMode.STOPWATCH);
        open.takeFocus(NOW.minusSeconds(20));
        open.touch(NOW.minusSeconds(20));
        stubOpen(open);

        service.heartbeat(ME, ROOM);

        ArgumentCaptor<RoomSession.FocusStretch> stretch = ArgumentCaptor.forClass(RoomSession.FocusStretch.class);
        verify(race).recordFocus(eq(room), eq(ME), stretch.capture());
        assertThat(stretch.getValue().seconds()).isEqualTo(20);
        assertThat(open.getStatus()).isEqualTo(PresenceStatus.FOCUS);
        verify(focusDays).add(ME, stretch.getValue().from(), stretch.getValue().to());
    }

    // ---------- helpers ----------

    /** An open session in FOCUS since {@code since}; last heartbeat and focus mark at that moment. */
    private static RoomSession focusing(Instant since, FocusMode mode) {
        RoomSession s = new RoomSession(ROOM, ME, since);
        s.changeStatus(PresenceStatus.FOCUS, null, null, mode, since);
        return s;
    }

    private void stubOpen(RoomSession open) {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
    }

    private static Room room() {
        Room room = new Room("Algoritma", null, RoomVisibility.PUBLIC, null, 4, UUID.randomUUID(), NOW, true);
        org.springframework.test.util.ReflectionTestUtils.setField(room, "id", ROOM);
        return room;
    }
}
