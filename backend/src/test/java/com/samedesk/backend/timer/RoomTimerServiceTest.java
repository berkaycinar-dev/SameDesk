package com.samedesk.backend.timer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.realtime.RoomEventPublisher;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomVisibility;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

/** Unit test of the room's shared timer (W11): repositories and the publisher are mocks. */
class RoomTimerServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final UUID OWNER = UUID.randomUUID();
    private static final UUID GUEST = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomTimerRepository timers = mock(RoomTimerRepository.class);
    private final TimerCommandRepository commands = mock(TimerCommandRepository.class);
    private final RoomEventPublisher events = mock(RoomEventPublisher.class);
    private final RoomTimerService service = new RoomTimerService(rooms, members, timers, commands, events,
            Clock.fixed(NOW, ZoneOffset.UTC));

    private Room room(RoomVisibility visibility, boolean shared) {
        Room room = new Room("Oda", null, visibility, visibility == RoomVisibility.PRIVATE ? "ABCD1234" : null, 6,
                OWNER, NOW.minusSeconds(3600), false);
        ReflectionTestUtils.setField(room, "id", ROOM);
        ReflectionTestUtils.setField(room, "sharedTimer", shared);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        when(rooms.findByIdForShare(ROOM)).thenReturn(Optional.of(room));
        return room;
    }

    private RoomTimer stubTimer(RoomTimer timer) {
        when(timers.findByRoomIdForUpdate(ROOM)).thenReturn(Optional.of(timer));
        return timer;
    }

    private static TimerCommandRequest request(TimerCommandType type, long version) {
        return new TimerCommandRequest(UUID.randomUUID(), version, type, null);
    }

    private static void assertCode(Runnable action, String code) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(BusinessRuleException.class,
                e -> assertThat(e.getCode()).isEqualTo(code));
    }

    @Test
    void anyoneWhoSeesAPublicRoomReadsItsSharedTimer() {
        room(RoomVisibility.PUBLIC, true);
        stubTimer(RoomTimer.idle(ROOM));

        TimerStateResponse res = service.get(GUEST, ROOM);

        verify(timers).insertIfAbsent(ROOM, "25-5", 1500);
        assertThat(res.status()).isEqualTo(TimerStatus.IDLE);
        assertThat(res.mode()).isEqualTo(TimerMode.POMODORO);
        verify(events, never()).publish(any(), any(), any());
    }

    @Test
    void aPrivateRoomLooksMissingToANonMember() {
        room(RoomVisibility.PRIVATE, true);
        when(members.existsByRoomIdAndUserId(ROOM, GUEST)).thenReturn(false);

        assertThatThrownBy(() -> service.get(GUEST, ROOM)).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> service.execute(GUEST, ROOM, request(TimerCommandType.START, 0)))
                .isInstanceOf(NotFoundException.class);
    }

    @Test
    void aRoomWithPersonalTimersHasNoSharedTimer() {
        room(RoomVisibility.PUBLIC, false);

        assertCode(() -> service.get(GUEST, ROOM), "SHARED_TIMER_OFF");
        assertCode(() -> service.execute(OWNER, ROOM, request(TimerCommandType.START, 0)), "SHARED_TIMER_OFF");
    }

    @Test
    void onlyTheOwnerRunsIt() {
        room(RoomVisibility.PRIVATE, true);
        when(members.existsByRoomIdAndUserId(ROOM, GUEST)).thenReturn(true);
        stubTimer(RoomTimer.idle(ROOM));

        assertCode(() -> service.execute(GUEST, ROOM, request(TimerCommandType.START, 0)), "NOT_ROOM_OWNER");
        verify(commands, never()).save(any());
    }

    @Test
    void theOwnersCommandIsSavedAndGoesToTheRoom() {
        room(RoomVisibility.PUBLIC, true);
        stubTimer(RoomTimer.idle(ROOM));

        TimerStateResponse res = service.execute(OWNER, ROOM, request(TimerCommandType.START, 0));

        assertThat(res.status()).isEqualTo(TimerStatus.RUNNING);
        assertThat(res.endsAt()).isEqualTo(NOW.plusSeconds(1500));
        assertThat(res.version()).isEqualTo(1);
        ArgumentCaptor<TimerCommand> saved = ArgumentCaptor.forClass(TimerCommand.class);
        verify(commands).save(saved.capture());
        assertThat(saved.getValue().getRoomId()).isEqualTo(ROOM);
        assertThat(saved.getValue().getUserId()).isEqualTo(OWNER);
        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(events).publish(eq(ROOM.toString()), eq("ROOM_TIMER_CHANGED"), payload.capture());
        RoomTimerEvent event = (RoomTimerEvent) payload.getValue();
        assertThat(event.change()).isEqualTo("STARTED");
        assertThat(event.roomId()).isEqualTo(ROOM);
        assertThat(event.status()).isEqualTo(TimerStatus.RUNNING);
        assertThat(event.version()).isEqualTo(1);
    }

    @Test
    void theOwnerSwitchesTheSharedTimerToAStopwatch() {
        room(RoomVisibility.PUBLIC, true);
        stubTimer(RoomTimer.idle(ROOM));

        TimerStateResponse res = service.execute(OWNER, ROOM,
                new TimerCommandRequest(UUID.randomUUID(), 0L, TimerCommandType.SET_MODE, null, TimerMode.STOPWATCH));

        assertThat(res.mode()).isEqualTo(TimerMode.STOPWATCH);
        assertThat(res.status()).isEqualTo(TimerStatus.IDLE);
    }

    @Test
    void aStaleVersionIsRefusedAndNothingIsSaved() {
        room(RoomVisibility.PUBLIC, true);
        stubTimer(RoomTimer.idle(ROOM));

        assertCode(() -> service.execute(OWNER, ROOM, request(TimerCommandType.START, 5)), "STALE_VERSION");
        verify(commands, never()).save(any());
        verify(events, never()).publish(any(), any(), any());
    }

    @Test
    void aRepeatedCommandGetsItsFirstAnswer() {
        room(RoomVisibility.PUBLIC, true);
        RoomTimer timer = stubTimer(RoomTimer.idle(ROOM));
        UUID commandId = UUID.randomUUID();
        timer.apply(TimerCommandType.START, null, NOW.minusSeconds(100));
        TimerCommand done = new TimerCommand(OWNER, ROOM, commandId, TimerCommandType.START, timer, NOW.minusSeconds(100));
        when(commands.findByRoomIdAndCommandId(ROOM, commandId)).thenReturn(Optional.of(done));

        TimerStateResponse res = service.execute(OWNER, ROOM,
                new TimerCommandRequest(commandId, 0L, TimerCommandType.START, null));

        assertThat(res.version()).isEqualTo(1);
        assertThat(res.remainingSeconds()).isEqualTo(1400);
        verify(commands, never()).save(any());
        verify(events, never()).publish(any(), any(), any());
    }

    @Test
    void aPhaseThatRanOutIsSettledOnReadAndAnnounced() {
        room(RoomVisibility.PUBLIC, true);
        RoomTimer timer = stubTimer(RoomTimer.idle(ROOM));
        timer.apply(TimerCommandType.START, null, NOW.minusSeconds(1600)); // focus ended 100 s ago

        TimerStateResponse res = service.get(GUEST, ROOM);

        assertThat(res.phase()).isEqualTo(TimerPhase.BREAK);
        assertThat(res.completedFocusBlocks()).isEqualTo(1);
        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(events).publish(eq(ROOM.toString()), eq("ROOM_TIMER_CHANGED"), payload.capture());
        assertThat(((RoomTimerEvent) payload.getValue()).change()).isEqualTo("SETTLED");
    }
}
