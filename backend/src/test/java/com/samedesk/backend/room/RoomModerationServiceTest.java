package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.github.GithubInstallationService;
import com.samedesk.backend.github.GithubLinkRepository;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.realtime.RoomEventPublisher;
import com.samedesk.backend.realtime.UserEventPublisher;
import com.samedesk.backend.realtime.UserQueue;
import com.samedesk.backend.stats.FocusDays;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * The owner kicks and bans (RoomModerationService). The session side is a real RoomSessionService over the same
 * mocks, so the visit is really closed as KICKED. Mocks only.
 */
class RoomModerationServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-16T10:00:00Z");
    private static final UUID OWNER = UUID.randomUUID();
    private static final UUID MEMBER = UUID.randomUUID();
    private static final UUID STRANGER = UUID.randomUUID();

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final RoomBanRepository bans = mock(RoomBanRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final RoomEventPublisher events = mock(RoomEventPublisher.class);
    private final UserEventPublisher userEvents = mock(UserEventPublisher.class);
    private final RaceService race = mock(RaceService.class);
    private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
    private final UserBlockService blocks = mock(UserBlockService.class);
    private final RoomSessionService roomSessions = new RoomSessionService(rooms, members, sessions, bans, blocks, race,
            mock(FocusDays.class), mock(GithubLinkRepository.class), mock(GithubInstallationService.class),
            mock(EmailVerificationGate.class), clock, 60, 240);
    private final RoomModerationService service = new RoomModerationService(rooms, members, bans, blocks, roomSessions, users,
            events, userEvents, race, clock);

    // ---------- kick ----------

    @Test
    void theOwnerKicksAMemberWhoseVisitEndsAsKickedAndBothSidesHearIt() {
        Room room = room(RoomVisibility.PRIVATE);
        RoomMember member = new RoomMember(room.getId(), MEMBER, RoomRole.MEMBER, NOW, 2);
        RoomSession open = new RoomSession(room.getId(), MEMBER, NOW.minusSeconds(20));
        when(members.findByRoomIdAndUserId(room.getId(), MEMBER)).thenReturn(Optional.of(member));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(room.getId(), MEMBER)).thenReturn(Optional.of(open));
        when(users.findById(MEMBER)).thenReturn(Optional.of(new User("m@b.co", "mert", "hash", NOW)));

        withCommit(() -> service.kick(OWNER, room.getId(), MEMBER));

        verify(members).delete(member);
        verify(race).left(room.getId(), MEMBER);
        verify(bans, never()).save(any());
        assertThat(open.isOpen()).isFalse();
        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.KICKED);
        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(events).publish(eq(room.getId().toString()), eq("MEMBER_REMOVED"), payload.capture());
        assertThat(((MemberRemovedEvent) payload.getValue()).username()).isEqualTo("mert");
        ArgumentCaptor<Object> personal = ArgumentCaptor.forClass(Object.class);
        verify(userEvents).publish(eq(UserQueue.ROOMS), eq(MEMBER), eq("REMOVED_FROM_ROOM"), personal.capture());
        RemovedFromRoomEvent heard = (RemovedFromRoomEvent) personal.getValue();
        assertThat(heard.roomName()).isEqualTo("Oda");
        assertThat(heard.banned()).isFalse();
    }

    @Test
    void theOwnerKicksSomeoneInsideAPublicRoom() {
        Room room = room(RoomVisibility.PUBLIC);
        RoomSession open = new RoomSession(room.getId(), MEMBER, NOW.minusSeconds(20));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(room.getId(), MEMBER)).thenReturn(Optional.of(open));

        withCommit(() -> service.kick(OWNER, room.getId(), MEMBER));

        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.KICKED);
        verify(members, never()).delete(any());
        verify(events).publish(eq(room.getId().toString()), eq("MEMBER_REMOVED"), any());
        verify(userEvents).publish(eq(UserQueue.ROOMS), eq(MEMBER), eq("REMOVED_FROM_ROOM"), any());
    }

    @Test
    void nothingIsPublishedBeforeTheKickCommits() {
        Room room = room(RoomVisibility.PRIVATE);
        when(members.findByRoomIdAndUserId(room.getId(), MEMBER))
                .thenReturn(Optional.of(new RoomMember(room.getId(), MEMBER, RoomRole.MEMBER, NOW, 1)));
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.kick(OWNER, room.getId(), MEMBER);
            verify(events, never()).publish(any(), any(), any());
            verify(userEvents, never()).publish(any(UserQueue.class), any(), any(), any());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void theOwnerCannotKickOrBanThemselves() {
        Room room = room(RoomVisibility.PRIVATE);
        assertThatThrownBy(() -> service.kick(OWNER, room.getId(), OWNER))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("OWNER_CANNOT_BE_REMOVED"));
        assertThatThrownBy(() -> service.ban(OWNER, room.getId(), OWNER))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("OWNER_CANNOT_BE_REMOVED"));
        verify(members, never()).delete(any());
        verify(bans, never()).save(any());
    }

    @Test
    void onlyTheOwnerKicksBansAndSeesOrLiftsBans() {
        Room room = room(RoomVisibility.PRIVATE);
        when(rooms.findById(room.getId())).thenReturn(Optional.of(room));
        when(members.existsByRoomIdAndUserId(room.getId(), MEMBER)).thenReturn(true);

        for (Runnable call : List.<Runnable>of(
                () -> service.kick(MEMBER, room.getId(), STRANGER),
                () -> service.ban(MEMBER, room.getId(), STRANGER),
                () -> service.unban(MEMBER, room.getId(), STRANGER),
                () -> service.bans(MEMBER, room.getId()))) {
            assertThatThrownBy(call::run)
                    .isInstanceOfSatisfying(BusinessRuleException.class,
                            e -> assertThat(e.getCode()).isEqualTo("NOT_ROOM_OWNER"));
        }
        // a stranger does not even learn the private room exists
        assertThatThrownBy(() -> service.ban(STRANGER, room.getId(), MEMBER))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));
        verify(bans, never()).save(any());
        verify(bans, never()).deleteByRoomIdAndUserId(any(), any());
    }

    @Test
    void kickingSomeoneWhoIsNotInTheRoomIsNotFound() {
        Room room = room(RoomVisibility.PRIVATE);
        assertThatThrownBy(() -> service.kick(OWNER, room.getId(), STRANGER))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("MEMBER_NOT_FOUND"));

        Room open = room(RoomVisibility.PUBLIC);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(open.getId(), STRANGER)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.ban(OWNER, open.getId(), STRANGER))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("MEMBER_NOT_FOUND"));
        verify(bans, never()).save(any());
    }

    // ---------- ban ----------

    @Test
    void banningKicksAndKeepsTheBanAndThePersonHearsTheyAreBanned() {
        Room room = room(RoomVisibility.PRIVATE);
        RoomMember member = new RoomMember(room.getId(), MEMBER, RoomRole.MEMBER, NOW, 2);
        when(members.findByRoomIdAndUserId(room.getId(), MEMBER)).thenReturn(Optional.of(member));

        withCommit(() -> service.ban(OWNER, room.getId(), MEMBER));

        verify(members).delete(member);
        ArgumentCaptor<RoomBan> saved = ArgumentCaptor.forClass(RoomBan.class);
        verify(bans).save(saved.capture());
        assertThat(saved.getValue().getRoomId()).isEqualTo(room.getId());
        assertThat(saved.getValue().getUserId()).isEqualTo(MEMBER);
        assertThat(saved.getValue().getBannedAt()).isEqualTo(NOW);
        ArgumentCaptor<Object> personal = ArgumentCaptor.forClass(Object.class);
        verify(userEvents).publish(eq(UserQueue.ROOMS), eq(MEMBER), eq("REMOVED_FROM_ROOM"), personal.capture());
        assertThat(((RemovedFromRoomEvent) personal.getValue()).banned()).isTrue();
    }

    @Test
    void theOwnerListsAndLiftsBans() {
        Room room = room(RoomVisibility.PUBLIC);
        when(rooms.findById(room.getId())).thenReturn(Optional.of(room));
        RoomBanRepository.BannedUser banned = mock(RoomBanRepository.BannedUser.class);
        when(banned.getUserId()).thenReturn(MEMBER);
        when(banned.getUsername()).thenReturn("mert");
        when(banned.getDisplayName()).thenReturn("Mert");
        when(banned.getBannedAt()).thenReturn(NOW);
        when(bans.findBanned(room.getId())).thenReturn(List.of(banned));

        assertThat(service.bans(OWNER, room.getId()))
                .containsExactly(new RoomBanResponse(MEMBER, "mert", "Mert", NOW));
        when(blocks.blockedBy(OWNER)).thenReturn(Set.of(MEMBER));
        assertThat(service.bans(OWNER, room.getId())).as("the owner also blocked them: no free text")
                .containsExactly(new RoomBanResponse(MEMBER, "mert", null, NOW));

        service.unban(OWNER, room.getId(), MEMBER);
        verify(bans).deleteByRoomIdAndUserId(room.getId(), MEMBER);
    }

    // ---------- helpers ----------

    /** Runs the call inside a fake transaction and commits it, so AfterCommit work runs. */
    private void withCommit(Runnable call) {
        TransactionSynchronizationManager.initSynchronization();
        try {
            call.run();
            for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCommit();
            }
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    private Room room(RoomVisibility visibility) {
        Room r = new Room("Oda", null, visibility, visibility == RoomVisibility.PRIVATE ? "CODE2345" : null, 6,
                OWNER, NOW);
        org.springframework.test.util.ReflectionTestUtils.setField(r, "id", UUID.randomUUID());
        when(rooms.findByIdForUpdate(r.getId())).thenReturn(Optional.of(r));
        return r;
    }
}
