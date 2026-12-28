package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.github.GithubInstallationService;
import com.samedesk.backend.github.GithubLinkRepository;
import com.samedesk.backend.github.GithubProperties;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.realtime.RoomEventPublisher;
import com.samedesk.backend.realtime.UserEventPublisher;
import com.samedesk.backend.realtime.UserQueue;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Handing a room to another person (PUT /rooms/{roomId}/owner). Mocks only; the races: the integration test. */
class RoomOwnershipTransferTest {

    private static final Instant NOW = Instant.parse("2026-12-28T10:00:00Z");
    private static final UUID OWNER = UUID.randomUUID();
    private static final UUID TARGET = UUID.randomUUID();
    private static final UUID STRANGER = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final RoomBanRepository bans = mock(RoomBanRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final RoomEventPublisher events = mock(RoomEventPublisher.class);
    private final UserEventPublisher userEvents = mock(UserEventPublisher.class);
    private final RoomSessionService roomSessions = mock(RoomSessionService.class);
    private final RoomService service = new RoomService(rooms, members, sessions, bans, users, events, userEvents,
            mock(RaceService.class), mock(GithubLinkRepository.class),
            new GithubProperties("", "", "", "", "", "", "http://localhost:5173/github-baglandi", true,
                    new GithubProperties.Commit(5, 5, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6)),
            mock(GithubInstallationService.class), mock(EmailVerificationGate.class),
            roomSessions, Clock.fixed(NOW, ZoneOffset.UTC));

    private Room room;
    private RoomMember ownerMembership;
    private RoomMember targetMembership;

    private Room room(RoomVisibility visibility) {
        room = new Room("Oda", null, visibility, visibility == RoomVisibility.PRIVATE ? "CODE2345" : null, 6,
                OWNER, NOW);
        ReflectionTestUtils.setField(room, "id", ROOM);
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        when(users.findById(TARGET)).thenReturn(Optional.of(mock(User.class)));
        if (visibility == RoomVisibility.PRIVATE) {
            ownerMembership = new RoomMember(ROOM, OWNER, RoomRole.OWNER, NOW, 0);
            targetMembership = new RoomMember(ROOM, TARGET, RoomRole.MEMBER, NOW, 1);
            when(members.findByRoomIdAndUserId(ROOM, OWNER)).thenReturn(Optional.of(ownerMembership));
            when(members.findByRoomIdAndUserId(ROOM, TARGET)).thenReturn(Optional.of(targetMembership));
            when(members.existsByRoomIdAndUserId(ROOM, TARGET)).thenReturn(true);
        }
        return room;
    }

    @Test
    void aPrivateRoomMovesTheOwnerAndBothRolesAndKeepsTheCodeToTheNewOwner() {
        room(RoomVisibility.PRIVATE);

        RoomResponse res = transfer(OWNER, TARGET);

        assertThat(room.getOwnerId()).isEqualTo(TARGET);
        assertThat(ownerMembership.getRole()).isEqualTo(RoomRole.MEMBER);
        assertThat(targetMembership.getRole()).isEqualTo(RoomRole.OWNER);
        assertThat(res.ownerId()).isEqualTo(TARGET);
        assertThat(res.myRole()).isEqualTo(RoomRole.MEMBER);
        assertThat(res.inviteCode()).isNull();
        // the old OWNER row is written before the new one exists (one OWNER per room in the database)
        InOrder order = inOrder(members, rooms);
        order.verify(members).flush();
        order.verify(rooms).flush();
        RoomOwnerChangedEvent personal = new RoomOwnerChangedEvent(ROOM, "Oda", TARGET);
        verify(userEvents).publish(UserQueue.ROOMS, OWNER, RoomOwnerChangedEvent.TYPE, personal);
        verify(userEvents).publish(UserQueue.ROOMS, TARGET, RoomOwnerChangedEvent.TYPE, personal);
        verify(events).publish(eq(ROOM.toString()), eq(RoomUpdatedEvent.TYPE), eq(RoomUpdatedEvent.of(room)));
        assertThat(RoomUpdatedEvent.of(room).ownerId()).isEqualTo(TARGET);
        verify(events, never()).publishLobby(anyString(), any());
    }

    @Test
    void theLocksAreTakenAccountsThenRoomThenUserRows() {
        room(RoomVisibility.PRIVATE);

        transfer(OWNER, TARGET);

        InOrder order = inOrder(users, rooms);
        order.verify(users).lockByKey(RoomService.accountLockKey(OWNER.compareTo(TARGET) < 0 ? OWNER : TARGET));
        order.verify(users).lockByKey(RoomService.accountLockKey(OWNER.compareTo(TARGET) < 0 ? TARGET : OWNER));
        order.verify(rooms).findByIdForUpdate(ROOM);
        order.verify(users).lockById(OWNER.compareTo(TARGET) < 0 ? OWNER : TARGET);
        order.verify(users).lockById(OWNER.compareTo(TARGET) < 0 ? TARGET : OWNER);
        order.verify(rooms).countByOwnerId(TARGET);
    }

    @Test
    void aPublicRoomNeedsTheTargetInsideAndTellsTheLobby() {
        room(RoomVisibility.PUBLIC);
        assertNotFound(() -> transfer(OWNER, TARGET), "MEMBER_NOT_FOUND");
        assertThat(room.getOwnerId()).isEqualTo(OWNER);

        when(roomSessions.inside(ROOM, TARGET)).thenReturn(true);
        RoomResponse res = transfer(OWNER, TARGET);

        assertThat(room.getOwnerId()).isEqualTo(TARGET);
        assertThat(res.myRole()).isNull();
        verify(events).publishLobby(eq(RoomUpdatedEvent.TYPE), any(RoomResponse.class));
        verify(members, never()).flush();
    }

    @Test
    void onlyTheOwnerTransfers() {
        room(RoomVisibility.PRIVATE);
        assertCode(() -> transfer(TARGET, OWNER), "NOT_ROOM_OWNER");
        // to a non-member a private room does not exist
        assertNotFound(() -> transfer(STRANGER, TARGET), "ROOM_NOT_FOUND");
        assertThat(room.getOwnerId()).isEqualTo(OWNER);
        verifyNoInteractions(events, userEvents);
    }

    @Test
    void theTargetCannotBeTheOwnerDeletedBannedOrAStranger() {
        room(RoomVisibility.PRIVATE);
        assertCode(() -> transfer(OWNER, OWNER), "TRANSFER_TO_SELF");
        assertNotFound(() -> transfer(OWNER, STRANGER), "MEMBER_NOT_FOUND");

        when(users.findById(STRANGER)).thenReturn(Optional.of(mock(User.class)));
        assertNotFound(() -> transfer(OWNER, STRANGER), "MEMBER_NOT_FOUND");

        User deleted = mock(User.class);
        when(deleted.getDeletedAt()).thenReturn(NOW);
        when(users.findById(STRANGER)).thenReturn(Optional.of(deleted));
        assertCode(() -> transfer(OWNER, STRANGER), "TARGET_ACCOUNT_DELETED");

        when(bans.existsByRoomIdAndUserId(ROOM, TARGET)).thenReturn(true);
        assertCode(() -> transfer(OWNER, TARGET), "TARGET_BANNED");
        assertThat(room.getOwnerId()).isEqualTo(OWNER);
        verifyNoInteractions(events, userEvents);
    }

    @Test
    void theRoomLimitHoldsForTheTargetAndTheJoinLimitForTheOldOwner() {
        room(RoomVisibility.PRIVATE);
        when(rooms.countByOwnerId(TARGET)).thenReturn((long) RoomService.MAX_OWNED_ROOMS);
        assertCode(() -> transfer(OWNER, TARGET), "TARGET_ROOM_LIMIT");

        when(rooms.countByOwnerId(TARGET)).thenReturn(0L);
        when(members.countByUserIdAndRole(OWNER, RoomRole.MEMBER)).thenReturn((long) RoomService.MAX_JOINED_ROOMS);
        assertCode(() -> transfer(OWNER, TARGET), "OWNER_JOIN_LIMIT");
        assertThat(room.getOwnerId()).isEqualTo(OWNER);
        assertThat(ownerMembership.getRole()).isEqualTo(RoomRole.OWNER);
    }

    private RoomResponse transfer(UUID actor, UUID target) {
        TransactionSynchronizationManager.initSynchronization();
        try {
            RoomResponse result = service.transferOwnership(actor, ROOM, target);
            TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
            return result;
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    private static void assertCode(Runnable action, String code) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(BusinessRuleException.class,
                e -> assertThat(e.getCode()).isEqualTo(code));
    }

    private static void assertNotFound(Runnable action, String code) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(NotFoundException.class,
                e -> assertThat(e.getCode()).isEqualTo(code));
    }
}
