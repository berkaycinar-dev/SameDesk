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
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** The owner's room management: theme on create, edit (PATCH) and removing a member. Mocks only. */
class RoomManagementServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final UUID OWNER = UUID.randomUUID();
    private static final UUID MEMBER = UUID.randomUUID();
    private static final UUID STRANGER = UUID.randomUUID();

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final RoomEventPublisher events = mock(RoomEventPublisher.class);
    private final UserEventPublisher userEvents = mock(UserEventPublisher.class);
    private final RaceService race = mock(RaceService.class);
    private final GithubLinkRepository githubLinks = mock(GithubLinkRepository.class);
    private final RoomService service = new RoomService(rooms, members, sessions, users, events, userEvents, race,
            githubLinks, new GithubProperties("", "", "", "", "", "", "http://localhost:5173/github-baglandi", true,
                    new GithubProperties.Commit(5, 5, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6)),
            mock(GithubInstallationService.class), mock(EmailVerificationGate.class), Clock.fixed(NOW, ZoneOffset.UTC));

    // ---------- theme on create ----------

    @Test
    void createKeepsTheChosenTheme() {
        stubSave();
        RoomResponse res = service.create(OWNER,
                new CreateRoomRequest("Oda", "not", null, null, null, null, "space"));
        assertThat(res.theme()).isEqualTo("space");
        assertThat(res.description()).isEqualTo("not");
    }

    @Test
    void createWithoutAThemeUsesTheDefault() {
        stubSave();
        assertThat(service.create(OWNER, new CreateRoomRequest("Oda", null, null, null)).theme()).isEqualTo("library");
    }

    @Test
    void anOlderSiteSendingTheThemeInTheDescriptionGetsItMovedToTheField() {
        stubSave();
        RoomResponse res = service.create(OWNER, new CreateRoomRequest("Oda", "theme:cabin", null, null));
        assertThat(res.theme()).isEqualTo("cabin");
        assertThat(res.description()).isNull();
    }

    @Test
    void legacyDescriptionWithAnUnknownThemeFallsBackToTheDefault() {
        assertThat(RoomTheme.fromLegacyDescription("theme:castle")).isEqualTo("library");
        assertThat(RoomTheme.fromLegacyDescription("theme: bar ")).isEqualTo("bar");
        assertThat(RoomTheme.fromLegacyDescription("a quiet room")).isNull();
        assertThat(RoomTheme.fromLegacyDescription(null)).isNull();
    }

    // ---------- update ----------

    @Test
    void theOwnerChangesNameDescriptionThemeAndSeatsAndTheRoomHearsIt() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        when(members.countByRoomId(room.getId())).thenReturn(3L);

        RoomResponse res = withCommit(() -> service.update(OWNER, room.getId(),
                new UpdateRoomRequest("  Yeni ad ", "   ", "bar", 4, null, null)));

        assertThat(res.name()).isEqualTo("Yeni ad");
        assertThat(res.description()).isNull();
        assertThat(res.theme()).isEqualTo("bar");
        assertThat(res.maxMembers()).isEqualTo(4);
        assertThat(res.inviteCode()).isEqualTo("CODE2345");
        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(events).publish(eq(room.getId().toString()), eq("ROOM_UPDATED"), payload.capture());
        RoomUpdatedEvent event = (RoomUpdatedEvent) payload.getValue();
        assertThat(event.theme()).isEqualTo("bar");
        assertThat(event.maxMembers()).isEqualTo(4);
    }

    @Test
    void missingFieldsStayAsTheyAre() {
        Room room = room(RoomVisibility.PUBLIC, 6);
        room.describe("sessiz");

        RoomResponse res = service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, null, null, null));

        assertThat(res.name()).isEqualTo("Oda");
        assertThat(res.description()).isEqualTo("sessiz");
        assertThat(res.theme()).isEqualTo("library");
        assertThat(res.maxMembers()).isEqualTo(6);
    }

    @Test
    void seatsCannotGoBelowThePrivateRoomsMembers() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        when(members.countByRoomId(room.getId())).thenReturn(4L);

        assertThatThrownBy(() -> service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, 3, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("CAPACITY_BELOW_MEMBERS"));
        assertThat(room.getMaxMembers()).isEqualTo(6);
        verify(events, never()).publish(any(), any(), any());
    }

    @Test
    void seatsCannotGoBelowThePeopleInsideAPublicRoom() {
        Room room = room(RoomVisibility.PUBLIC, 8);
        when(sessions.countByRoomIdAndEndedAtIsNull(room.getId())).thenReturn(5L);

        assertThatThrownBy(() -> service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, 4, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("CAPACITY_BELOW_MEMBERS"));
        assertThat(service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, 5, null, null))
                .maxMembers()).isEqualTo(5);
    }

    @Test
    void aBlankNameIsRefused() {
        Room room = room(RoomVisibility.PUBLIC, 8);
        assertThatThrownBy(() -> service.update(OWNER, room.getId(), new UpdateRoomRequest("  ", null, null, null, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("ROOM_NAME_BLANK"));
    }

    @Test
    void onlyTheOwnerEditsAndAPrivateRoomStaysHiddenFromStrangers() {
        Room open = room(RoomVisibility.PUBLIC, 8);
        assertThatThrownBy(() -> service.update(STRANGER, open.getId(), new UpdateRoomRequest("x", null, null, null, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> assertThat(e.getCode()).isEqualTo("NOT_ROOM_OWNER"));

        Room hidden = room(RoomVisibility.PRIVATE, 8);
        assertThatThrownBy(() -> service.update(STRANGER, hidden.getId(), new UpdateRoomRequest("x", null, null, null, null, null)))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));

        when(members.existsByRoomIdAndUserId(hidden.getId(), MEMBER)).thenReturn(true);
        assertThatThrownBy(() -> service.update(MEMBER, hidden.getId(), new UpdateRoomRequest("x", null, null, null, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> assertThat(e.getCode()).isEqualTo("NOT_ROOM_OWNER"));
        assertThat(hidden.getName()).isEqualTo("Oda");
    }

    @Test
    void turningTheCommitBonusOnNeedsTheOwnersGithubAndTheRace() {
        Room room = room(RoomVisibility.PUBLIC, 8);
        assertThatThrownBy(() -> service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, null, true, true)))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> assertThat(e.getCode()).isEqualTo("GITHUB_NOT_LINKED"));
        assertThat(room.isRaceEnabled()).isFalse();

        when(githubLinks.existsById(OWNER)).thenReturn(true);
        RoomResponse on = service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, null, true, true));
        assertThat(on.raceEnabled()).isTrue();
        assertThat(on.commitBonusEnabled()).isTrue();

        RoomResponse off = service.update(OWNER, room.getId(), new UpdateRoomRequest(null, null, null, null, false, null));
        assertThat(off.raceEnabled()).isFalse();
        assertThat(off.commitBonusEnabled()).as("no bonus without the race").isFalse();
    }

    // ---------- remove a member ----------

    @Test
    void theOwnerRemovesAMemberWhoseVisitEndsAndBothSidesHearIt() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        RoomMember member = new RoomMember(room.getId(), MEMBER, RoomRole.MEMBER, NOW, 2);
        RoomSession open = new RoomSession(room.getId(), MEMBER, NOW.minusSeconds(300));
        when(members.findByRoomIdAndUserId(room.getId(), MEMBER)).thenReturn(Optional.of(member));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(room.getId(), MEMBER)).thenReturn(Optional.of(open));
        when(users.findById(MEMBER)).thenReturn(Optional.of(new User("m@b.co", "mert", "hash", NOW)));

        withCommit(() -> {
            service.removeMember(OWNER, room.getId(), MEMBER);
            return null;
        });

        verify(members).delete(member);
        verify(race).left(room.getId(), MEMBER);
        assertThat(open.isOpen()).isFalse();
        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.LEFT_ROOM);
        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(events).publish(eq(room.getId().toString()), eq("MEMBER_REMOVED"), payload.capture());
        assertThat(((MemberRemovedEvent) payload.getValue()).username()).isEqualTo("mert");
        ArgumentCaptor<Object> personal = ArgumentCaptor.forClass(Object.class);
        verify(userEvents).publish(eq(UserQueue.ROOMS), eq(MEMBER), eq("REMOVED_FROM_ROOM"), personal.capture());
        assertThat(((RemovedFromRoomEvent) personal.getValue()).roomName()).isEqualTo("Oda");
    }

    @Test
    void nothingIsPublishedBeforeTheRemovalCommits() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        when(members.findByRoomIdAndUserId(room.getId(), MEMBER))
                .thenReturn(Optional.of(new RoomMember(room.getId(), MEMBER, RoomRole.MEMBER, NOW, 1)));
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.removeMember(OWNER, room.getId(), MEMBER);
            verify(events, never()).publish(any(), any(), any());
            verify(userEvents, never()).publish(any(UserQueue.class), any(), any(), any());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void theOwnerCannotRemoveThemselves() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        assertThatThrownBy(() -> service.removeMember(OWNER, room.getId(), OWNER))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("OWNER_CANNOT_BE_REMOVED"));
        verify(members, never()).delete(any());
    }

    @Test
    void aMemberCannotRemoveSomeoneElse() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        when(members.existsByRoomIdAndUserId(room.getId(), MEMBER)).thenReturn(true);
        assertThatThrownBy(() -> service.removeMember(MEMBER, room.getId(), STRANGER))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> assertThat(e.getCode()).isEqualTo("NOT_ROOM_OWNER"));
    }

    @Test
    void removingSomeoneWhoIsNotAMemberIsNotFound() {
        Room room = room(RoomVisibility.PRIVATE, 6);
        assertThatThrownBy(() -> service.removeMember(OWNER, room.getId(), STRANGER))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("MEMBER_NOT_FOUND"));

        Room open = room(RoomVisibility.PUBLIC, 6);
        assertThatThrownBy(() -> service.removeMember(OWNER, open.getId(), STRANGER))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("MEMBER_NOT_FOUND"));
    }

    // ---------- helpers ----------

    /** Runs the call inside a fake transaction and commits it, so AfterCommit work runs. */
    private <T> T withCommit(java.util.function.Supplier<T> call) {
        TransactionSynchronizationManager.initSynchronization();
        try {
            T result = call.get();
            for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
                sync.afterCommit();
            }
            return result;
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    private Room room(RoomVisibility visibility, int seats) {
        Room r = new Room("Oda", null, visibility, visibility == RoomVisibility.PRIVATE ? "CODE2345" : null, seats,
                OWNER, NOW);
        setId(r, UUID.randomUUID());
        when(rooms.findByIdForUpdate(r.getId())).thenReturn(Optional.of(r));
        return r;
    }

    private void stubSave() {
        when(rooms.saveAndFlush(any(Room.class))).thenAnswer(inv -> {
            Room r = inv.getArgument(0);
            setId(r, UUID.randomUUID());
            return r;
        });
    }

    private static void setId(Room room, UUID id) {
        try {
            var f = Room.class.getDeclaredField("id");
            f.setAccessible(true);
            f.set(room, id);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
