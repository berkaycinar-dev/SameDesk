package com.samedesk.backend.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomSessionRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.user.SimpSubscription;
import org.springframework.messaging.simp.user.SimpUserRegistry;

class LobbyPublisherTest {

    private final SimpUserRegistry users = mock(SimpUserRegistry.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final SimpMessagingTemplate messaging = mock(SimpMessagingTemplate.class);
    private final LobbyPublisher publisher = new LobbyPublisher(users, sessions, messaging,
            Clock.fixed(Instant.parse("2026-12-15T12:00:00Z"), ZoneOffset.UTC));
    private final UUID roomA = UUID.randomUUID();
    private final UUID roomB = UUID.randomUUID();

    private void listenerPresent() {
        when(users.findSubscriptions(any())).thenReturn(Set.of(mock(SimpSubscription.class)));
    }

    private static RoomMemberRepository.RoomCount count(UUID room, long total) {
        return new RoomMemberRepository.RoomCount() {
            @Override
            public UUID getRoomId() {
                return room;
            }

            @Override
            public long getTotal() {
                return total;
            }
        };
    }

    @SuppressWarnings("unchecked")
    private List<LobbyPublisher.RoomCount> lastSent(int times) {
        var event = ArgumentCaptor.forClass(StompRoomEventPublisher.LobbyEvent.class);
        verify(messaging, times(times)).convertAndSend(eq(StompRoomAccess.LOBBY_DESTINATION), event.capture());
        var last = event.getValue();
        assertThat(last.type()).isEqualTo("ROOM_COUNTS");
        return ((LobbyPublisher.Counts) last.payload()).rooms();
    }

    @Test
    void queriesNothingWhileNobodyListens() {
        when(users.findSubscriptions(any())).thenReturn(Set.of());

        publisher.publishChanges();

        verifyNoInteractions(sessions, messaging);
    }

    @Test
    void sendsOnlyRoomsWhoseCountChangedAndNothingWhenNothingChanged() {
        listenerPresent();
        when(sessions.countInsidePublicRooms()).thenReturn(List.of(count(roomA, 2), count(roomB, 1)));
        publisher.publishChanges();
        assertThat(lastSent(1)).containsExactlyInAnyOrder(new LobbyPublisher.RoomCount(roomA, 2),
                new LobbyPublisher.RoomCount(roomB, 1));

        // Same numbers: silent.
        publisher.publishChanges();
        verify(messaging, times(1)).convertAndSend(eq(StompRoomAccess.LOBBY_DESTINATION), any(Object.class));

        // Only A changed.
        when(sessions.countInsidePublicRooms()).thenReturn(List.of(count(roomA, 3), count(roomB, 1)));
        publisher.publishChanges();
        assertThat(lastSent(2)).containsExactly(new LobbyPublisher.RoomCount(roomA, 3));
    }

    @Test
    void aRoomThatEmptiedIsReportedWithZero() {
        listenerPresent();
        when(sessions.countInsidePublicRooms()).thenReturn(List.of(count(roomA, 2)));
        publisher.publishChanges();

        when(sessions.countInsidePublicRooms()).thenReturn(List.of());
        publisher.publishChanges();

        assertThat(lastSent(2)).containsExactly(new LobbyPublisher.RoomCount(roomA, 0));
    }

    @Test
    void aNewListenerGetsEveryRoomWithPeopleOnItsFirstTick() {
        listenerPresent();
        when(sessions.countInsidePublicRooms()).thenReturn(List.of(count(roomA, 2)));
        publisher.publishChanges();

        // Everyone left the lobby, then someone came back.
        when(users.findSubscriptions(any())).thenReturn(Set.of());
        publisher.publishChanges();
        listenerPresent();
        publisher.publishChanges();

        assertThat(lastSent(2)).containsExactly(new LobbyPublisher.RoomCount(roomA, 2));
    }

    @Test
    void aListenerJoiningAQuietLobbyGetsTheCurrentCounts() {
        var first = mock(SimpSubscription.class);
        var second = mock(SimpSubscription.class);
        when(users.findSubscriptions(any())).thenReturn(Set.of(first));
        when(sessions.countInsidePublicRooms()).thenReturn(List.of(count(roomA, 2), count(roomB, 1)));
        publisher.publishChanges();
        publisher.publishChanges();
        verify(messaging, times(1)).convertAndSend(eq(StompRoomAccess.LOBBY_DESTINATION), any(Object.class));

        // Counts do not change, but a second client subscribes.
        when(users.findSubscriptions(any())).thenReturn(Set.of(first, second));
        publisher.publishChanges();

        assertThat(lastSent(2)).containsExactlyInAnyOrder(new LobbyPublisher.RoomCount(roomA, 2),
                new LobbyPublisher.RoomCount(roomB, 1));

        // Same two listeners again: silent.
        publisher.publishChanges();
        verify(messaging, times(2)).convertAndSend(eq(StompRoomAccess.LOBBY_DESTINATION), any(Object.class));
    }

    @Test
    void aFailedTickRetriesTheSameDifference() {
        listenerPresent();
        when(sessions.countInsidePublicRooms()).thenThrow(new IllegalStateException("db down"))
                .thenReturn(List.of(count(roomA, 1)));

        publisher.publishChanges();
        verify(messaging, never()).convertAndSend(any(String.class), any(Object.class));

        publisher.publishChanges();
        assertThat(lastSent(1)).containsExactly(new LobbyPublisher.RoomCount(roomA, 1));
        verifyNoMoreInteractions(messaging);
    }
}
