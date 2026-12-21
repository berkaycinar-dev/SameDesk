package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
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

/** Renewing the invite code and the invite link preview. Mocks only. */
class RoomInviteCodeServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final UUID OWNER = UUID.randomUUID();
    private static final UUID MEMBER = UUID.randomUUID();
    private static final UUID STRANGER = UUID.randomUUID();
    private static final String OLD_CODE = "CODE2345";

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final RoomEventPublisher events = mock(RoomEventPublisher.class);
    private final UserEventPublisher userEvents = mock(UserEventPublisher.class);
    private final RoomSessionService roomSessions = mock(RoomSessionService.class);
    private final RoomService service = new RoomService(rooms, members, sessions, mock(RoomBanRepository.class), users, events, userEvents,
            mock(RaceService.class), mock(GithubLinkRepository.class),
            new GithubProperties("", "", "", "", "", "", "http://localhost:5173/github-baglandi", true,
                    new GithubProperties.Commit(5, 5, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6)),
            mock(GithubInstallationService.class), mock(EmailVerificationGate.class),
            roomSessions, Clock.fixed(NOW, ZoneOffset.UTC));

    // ---------- renew ----------

    @Test
    void theOwnerGetsANewWellFormedCodeAndOnlyTheirOwnQueueHearsIt() {
        Room room = room(RoomVisibility.PRIVATE);
        when(rooms.existsByInviteCode(OLD_CODE)).thenReturn(true);
        when(members.countByRoomId(room.getId())).thenReturn(3L);

        RoomResponse res = withCommit(() -> service.renewInviteCode(OWNER, room.getId()));

        assertThat(res.inviteCode()).isNotEqualTo(OLD_CODE).isEqualTo(room.getInviteCode());
        assertThat(RoomService.isWellFormedCode(res.inviteCode())).isTrue();
        assertThat(res.myRole()).isEqualTo(RoomRole.OWNER);
        assertThat(res.memberCount()).isEqualTo(3);
        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(userEvents).publish(eq(UserQueue.ROOMS), eq(OWNER), eq("INVITE_CODE_RENEWED"), payload.capture());
        InviteCodeRenewedEvent event = (InviteCodeRenewedEvent) payload.getValue();
        assertThat(event.roomId()).isEqualTo(room.getId());
        assertThat(event.inviteCode()).isEqualTo(res.inviteCode());
        // the room channel (members) never carries the code
        verify(events, never()).publish(any(), any(), any());
    }

    @Test
    void theOldCodeNoLongerJoins() {
        Room room = room(RoomVisibility.PRIVATE);
        service.renewInviteCode(OWNER, room.getId());
        when(members.findByRoomIdAndUserId(room.getId(), STRANGER)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.join(STRANGER, room.getId(), OLD_CODE))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));
    }

    @Test
    void nothingIsPublishedBeforeTheRenewalCommits() {
        Room room = room(RoomVisibility.PRIVATE);
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.renewInviteCode(OWNER, room.getId());
            verify(userEvents, never()).publish(any(UserQueue.class), any(), anyString(), any());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void onlyTheOwnerRenewsAndStrangersDoNotLearnTheRoomExists() {
        Room room = room(RoomVisibility.PRIVATE);
        assertThatThrownBy(() -> service.renewInviteCode(STRANGER, room.getId()))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));

        when(members.existsByRoomIdAndUserId(room.getId(), MEMBER)).thenReturn(true);
        assertThatThrownBy(() -> service.renewInviteCode(MEMBER, room.getId()))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> assertThat(e.getCode()).isEqualTo("NOT_ROOM_OWNER"));
        assertThat(room.getInviteCode()).isEqualTo(OLD_CODE);
    }

    @Test
    void aPublicRoomHasNoCodeToRenew() {
        Room room = room(RoomVisibility.PUBLIC);
        assertThatThrownBy(() -> service.renewInviteCode(OWNER, room.getId()))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_PRIVATE"));
        assertThat(room.getInviteCode()).isNull();
    }

    // ---------- preview ----------

    @Test
    void previewShowsOnlyWhatJoiningNeeds() {
        Room room = room(RoomVisibility.PRIVATE);
        room.useTheme("cabin");
        room.describe("özel not");
        when(rooms.findByInviteCode(OLD_CODE)).thenReturn(Optional.of(room));
        when(members.countByRoomId(room.getId())).thenReturn(4L);

        InvitePreviewResponse res = service.invitePreview(" code 2345 ");

        assertThat(res).isEqualTo(new InvitePreviewResponse("Oda", "cabin", 4, 6, false, false));
        // no id, owner, description or member list: the record has no such fields
        assertThat(InvitePreviewResponse.class.getRecordComponents()).extracting("name")
                .containsExactly("name", "theme", "memberCount", "maxMembers", "raceEnabled", "commitBonusEnabled");
    }

    @Test
    void unknownOrMalformedCodesAreNotFoundAndMalformedOnesNeverReachTheDatabase() {
        when(rooms.findByInviteCode(any())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.invitePreview("ZZZZ2345"))
                .isInstanceOfSatisfying(NotFoundException.class, e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));

        for (String bad : new String[] {"", "SHORT", "CODE23456", "CODE-345", "CODE%345", "../../ab"}) {
            assertThatThrownBy(() -> service.invitePreview(bad)).isInstanceOf(NotFoundException.class);
        }
        verify(rooms).findByInviteCode("ZZZZ2345");
        verify(rooms, never()).findByInviteCode("CODE-345");
    }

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

    private Room room(RoomVisibility visibility) {
        Room r = new Room("Oda", null, visibility, visibility == RoomVisibility.PRIVATE ? OLD_CODE : null, 6, OWNER, NOW);
        try {
            var f = Room.class.getDeclaredField("id");
            f.setAccessible(true);
            f.set(r, UUID.randomUUID());
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
        when(rooms.findByIdForUpdate(r.getId())).thenReturn(Optional.of(r));
        return r;
    }
}
