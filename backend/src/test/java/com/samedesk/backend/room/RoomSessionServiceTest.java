package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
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
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.stats.FocusDays;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Unit test: repositories are mocks. No Spring, no database. */
class RoomSessionServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-09T10:00:00Z");
    private static final UUID ME = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();

    private final RoomRepository rooms = mock(RoomRepository.class);
    private final RoomMemberRepository members = mock(RoomMemberRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final RoomBanRepository bans = mock(RoomBanRepository.class);
    private final UserBlockService blocks = mock(UserBlockService.class);
    private final RaceService race = mock(RaceService.class);
    private final FocusDays focusDays = mock(FocusDays.class);
    private final GithubLinkRepository githubLinks = mock(GithubLinkRepository.class);
    private final GithubInstallationService githubInstallations = mock(GithubInstallationService.class);
    private final EmailVerificationGate verifiedEmail = mock(EmailVerificationGate.class);
    private final RoomSessionService service =
            new RoomSessionService(rooms, members, sessions, bans, blocks, race, focusDays, githubLinks, githubInstallations,
                    verifiedEmail, Clock.fixed(NOW, ZoneOffset.UTC), 86_400, 1_440); // stale and focus-cap rules: RoomSessionStaleTest

    // ---------- enter ----------

    @Test
    void enterNeedsAVerifiedEmail() {
        stubRoom(RoomVisibility.PUBLIC, true);
        org.mockito.Mockito.doThrow(new BusinessRuleException(EmailVerificationGate.NOT_VERIFIED, "Verify first."))
                .when(verifiedEmail).requireVerified(ME);

        assertThatThrownBy(() -> service.enter(ME, ROOM)).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo("EMAIL_NOT_VERIFIED");
        verify(sessions, never()).save(any(RoomSession.class));
    }

    @Test
    void enterOpensNewSessionForMember() {
        stubRoom(RoomVisibility.PUBLIC, true);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        RoomSessionResponse res = service.enter(ME, ROOM);

        assertThat(res.roomId()).isEqualTo(ROOM);
        assertThat(res.startedAt()).isEqualTo(NOW);
        assertThat(res.lastSeenAt()).isEqualTo(NOW);
        verify(sessions).save(any(RoomSession.class));
    }

    @Test
    void enterAgainKeepsTheOpenSessionAndRefreshesIt() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(120));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        RoomSessionResponse res = service.enter(ME, ROOM);

        assertThat(res.startedAt()).isEqualTo(NOW.minusSeconds(120));
        assertThat(res.lastSeenAt()).isEqualTo(NOW);
        verify(sessions, never()).save(any());
    }

    @Test
    void anyoneEntersAPublicRoomWithoutMembership() {
        stubRoom(RoomVisibility.PUBLIC, false);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        verify(sessions).save(any(RoomSession.class));
    }

    @Test
    void aFullPublicRoomCannotBeEntered() {
        stubRoom(RoomVisibility.PUBLIC, false); // 4 seats
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findSeatsTaken(ROOM)).thenReturn(List.of(0, 1, 2, 3));

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("ROOM_FULL"));
        verify(sessions, never()).save(any());
    }

    @Test
    void aPrivateRoomMemberSitsAtTheirMemberSeat() {
        stubRoom(RoomVisibility.PRIVATE, true); // member seat 2
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        org.mockito.ArgumentCaptor<RoomSession> saved = org.mockito.ArgumentCaptor.forClass(RoomSession.class);
        verify(sessions).save(saved.capture());
        assertThat(saved.getValue().getSeat()).isEqualTo(2);
        verify(sessions, never()).findSeatsTaken(any());
    }

    @Test
    void aPrivateRoomListsEveryMemberAndThoseNotInsideAsAway() {
        stubRoomForRead(RoomVisibility.PRIVATE, true);
        UUID other = UUID.randomUUID();
        when(sessions.findMemberPresence(ROOM)).thenReturn(List.of(
                presence(ME, 0, NOW.minusSeconds(600), PresenceStatus.FOCUS, null),
                presence(other, 1, null, null, NOW.minusSeconds(3600))));

        List<ActiveMemberResponse> res = service.active(ME, ROOM);

        assertThat(res).hasSize(2);
        assertThat(res.get(0).online()).isTrue();
        assertThat(res.get(0).status()).isEqualTo(PresenceStatus.FOCUS);
        assertThat(res.get(1).online()).isFalse();
        assertThat(res.get(1).status()).isEqualTo(PresenceStatus.AWAY); // closed the app / in another room
        assertThat(res.get(1).seat()).isEqualTo(1);
        assertThat(res.get(1).statusSince()).isEqualTo(NOW.minusSeconds(3600)); // away since they left
        verify(sessions, never()).findActive(any());
    }

    @Test
    void someoneTheCallerBlockedStaysInTheListWithoutTheirFreeText() {
        stubRoomForRead(RoomVisibility.PRIVATE, true);
        UUID other = UUID.randomUUID();
        when(sessions.findMemberPresence(ROOM)).thenReturn(List.of(
                presence(ME, 0, NOW.minusSeconds(600), PresenceStatus.FOCUS, null),
                presence(other, 1, NOW.minusSeconds(60), PresenceStatus.FOCUS, null)));
        when(blocks.blockedBy(ME)).thenReturn(Set.of(other));

        List<ActiveMemberResponse> res = service.active(ME, ROOM);

        assertThat(res).hasSize(2);
        assertThat(res.get(0).displayName()).isEqualTo("Ad 0");
        assertThat(res.get(1).displayName()).isNull();
        assertThat(res.get(1).workingOn()).isNull();
        assertThat(res.get(1).username()).isEqualTo("u1");
        assertThat(res.get(1).seat()).isEqualTo(1);
        assertThat(res.get(1).online()).isTrue();
        // The snapshot for the whole room is the same for everyone.
        assertThat(service.presence(ROOM).get(1).displayName()).isEqualTo("Ad 1");
    }

    private static RoomSessionRepository.MemberPresence presence(UUID user, int seat, Instant startedAt,
                                                                 PresenceStatus status, Instant lastLeftAt) {
        return new RoomSessionRepository.MemberPresence() {
            public UUID getUserId() { return user; }
            public String getUsername() { return "u" + seat; }
            public String getDisplayName() { return "Ad " + seat; }
            public String getWorkingOn() { return "tez"; }
            public RoomRole getRole() { return RoomRole.MEMBER; }
            public Integer getSeat() { return seat; }
            public String getAvatar() { return null; }
            public Instant getJoinedAt() { return NOW.minusSeconds(86400); }
            public Instant getStartedAt() { return startedAt; }
            public PresenceStatus getStatus() { return status; }
            public String getBreakSpot() { return null; }
            public Integer getBreakSlot() { return null; }
            public Instant getStatusSince() { return startedAt; }
            public Instant getLastLeftAt() { return lastLeftAt; }
        };
    }

    @Test
    void enterPrivateRoomWithoutMembershipLooksLikeUnknownRoom() {
        stubRoom(RoomVisibility.PRIVATE, false);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));
    }

    @Test
    void enterUnknownRoomIsNotFound() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("ROOM_NOT_FOUND"));
    }

    // ---------- heartbeat ----------

    @Test
    void heartbeatRefreshesLastSeen() {
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(30));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.heartbeat(ME, ROOM);

        assertThat(open.getLastSeenAt()).isEqualTo(NOW);
        assertThat(open.isOpen()).isTrue();
    }

    @Test
    void heartbeatWithoutOpenSessionIsSessionNotFound() {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_NOT_FOUND"));
    }

    @Test
    void heartbeatAfterMovingToAnotherRoomIsSessionMoved() {
        UUID there = stubMovedTo(NOW.minusSeconds(30)); // the other room's tab is alive

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> {
                    assertThat(e.getCode()).isEqualTo("SESSION_MOVED");
                    assertThat(e.getDetails()).containsEntry("roomId", there); // where the person is now
                });
    }

    @Test
    void heartbeatAfterMovingIsSessionNotFoundWhenTheOtherRoomsTabIsGoneToo() {
        stubMovedTo(NOW.minusSeconds(2 * 86_400)); // older than the timeout of this service (a day)

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_NOT_FOUND"));
    }

    @Test
    void heartbeatAfterMovingIsSessionNotFoundWhenNotInsideAnyRoom() {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(ended(ROOM, SessionEndReason.MOVED)));
        when(sessions.findByUserIdAndEndedAtIsNull(ME)).thenReturn(List.of()); // exited the other room since

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_NOT_FOUND"));
    }

    @Test
    void heartbeatAfterATimeoutIsSessionNotFoundEvenWhenInsideAnotherRoom() {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(ended(ROOM, SessionEndReason.TIMEOUT))); // asleep, not moved
        when(sessions.findByUserIdAndEndedAtIsNull(ME))
                .thenReturn(List.of(new RoomSession(UUID.randomUUID(), ME, NOW.minusSeconds(30))));

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_NOT_FOUND"));
    }

    // ---------- kick and ban ----------

    @Test
    void aBannedPersonCannotEnterAPublicOrAPrivateRoom() {
        for (RoomVisibility visibility : RoomVisibility.values()) {
            stubRoom(visibility, true);
            when(bans.existsByRoomIdAndUserId(ROOM, ME)).thenReturn(true);

            assertThatThrownBy(() -> service.enter(ME, ROOM))
                    .isInstanceOfSatisfying(BusinessRuleException.class,
                            e -> assertThat(e.getCode()).isEqualTo("BANNED_FROM_ROOM"));
        }
        verify(sessions, never()).save(any());
    }

    @Test
    void heartbeatAfterAKickIsRemovedFromRoomSoTheClientDoesNotEnterBack() {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(ended(ROOM, SessionEndReason.KICKED)));

        assertThatThrownBy(() -> service.heartbeat(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> {
                    assertThat(e.getCode()).isEqualTo("REMOVED_FROM_ROOM");
                    assertThat(e.getDetails()).containsEntry("banned", false);
                });

        when(bans.existsByRoomIdAndUserId(ROOM, ME)).thenReturn(true);
        stubRoom(RoomVisibility.PUBLIC, false);
        assertThatThrownBy(() -> service.changeStatus(ME, ROOM,
                new ChangeStatusRequest(PresenceStatus.FOCUS, null, null, null, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> {
                    assertThat(e.getCode()).isEqualTo("REMOVED_FROM_ROOM");
                    assertThat(e.getDetails()).containsEntry("banned", true);
                });
    }

    @Test
    void kickOutClosesTheVisitAsKickedCountsTheFocusAndClearsThePublicRace() {
        Room room = raceRoom(RoomVisibility.PUBLIC);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(30));
        open.changeStatus(PresenceStatus.FOCUS, null, null, NOW.minusSeconds(30));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        assertThat(service.kickOut(ROOM, ME)).isTrue();

        assertThat(open.isOpen()).isFalse();
        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.KICKED);
        verify(race).recordFocus(eq(room), eq(ME), any(RoomSession.FocusStretch.class));
        verify(race).exited(room, ME);
    }

    @Test
    void kickOutOfSomeoneNotInsideChangesNothing() {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());

        assertThat(service.kickOut(ROOM, ME)).isFalse();
    }

    // ---------- exit ----------

    @Test
    void exitClosesOpenSessionWithExitReason() {
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(300));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.exit(ME, ROOM);

        assertThat(open.isOpen()).isFalse();
        assertThat(open.getEndedAt()).isEqualTo(NOW);
        assertThat(open.getEndReason()).isEqualTo(SessionEndReason.EXIT);
    }

    @Test
    void exitWithoutOpenSessionDoesNothing() {
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());

        service.exit(ME, ROOM); // must not throw
    }

    // ---------- active ----------

    @Test
    void activeListsPeopleInsideForMembers() {
        stubRoomForRead(RoomVisibility.PUBLIC, true);
        RoomSessionRepository.ActiveSession row = new RoomSessionRepository.ActiveSession() {
            @Override
            public UUID getUserId() {
                return ME;
            }

            @Override
            public String getUsername() {
                return "ada_l";
            }

            @Override
            public String getDisplayName() {
                return "Ada";
            }

            @Override
            public String getWorkingOn() {
                return null;
            }

            @Override
            public RoomRole getRole() {
                return RoomRole.MEMBER;
            }

            @Override
            public Instant getStartedAt() {
                return NOW;
            }

            @Override
            public String getAvatar() {
                return "{\"body\":\"female\"}";
            }

            @Override
            public Integer getSeat() {
                return 2;
            }

            @Override
            public PresenceStatus getStatus() {
                return PresenceStatus.BREAK;
            }

            @Override
            public String getBreakSpot() {
                return "sofa";
            }

            @Override
            public Integer getBreakSlot() {
                return 1;
            }

            @Override
            public Instant getStatusSince() {
                return NOW;
            }
        };
        when(sessions.findActive(ROOM)).thenReturn(List.of(row));

        List<ActiveMemberResponse> res = service.active(ME, ROOM);

        assertThat(res).hasSize(1);
        assertThat(res.get(0).username()).isEqualTo("ada_l");
        assertThat(res.get(0).role()).isEqualTo(RoomRole.MEMBER);
        assertThat(res.get(0).avatar()).isEqualTo("{\"body\":\"female\"}");
        assertThat(res.get(0).seat()).isEqualTo(2);
        assertThat(res.get(0).slot()).isEqualTo(1);
    }

    @Test
    void activeIsHiddenFromNonMembersOfPrivateRoom() {
        stubRoomForRead(RoomVisibility.PRIVATE, false);

        assertThatThrownBy(() -> service.active(ME, ROOM)).isInstanceOf(NotFoundException.class);
        verify(sessions, never()).findActive(any());
    }

    // ---------- closeStale ----------

    @Test
    void closeStaleClosesWithTimeoutReason() {
        Instant cutoff = NOW.minusSeconds(60);
        RoomSession a = new RoomSession(ROOM, ME, NOW.minusSeconds(300));
        RoomSession b = new RoomSession(ROOM, UUID.randomUUID(), NOW.minusSeconds(200));
        when(sessions.findStaleForUpdate(cutoff)).thenReturn(List.of(a, b));

        assertThat(service.closeStale(cutoff)).isEqualTo(2);
        assertThat(a.getEndReason()).isEqualTo(SessionEndReason.TIMEOUT);
        assertThat(b.getEndReason()).isEqualTo(SessionEndReason.TIMEOUT);
    }

    // ---------- helpers ----------

    // ---------- status ----------

    @Test
    void breakAtAFreeSpotIsStored() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(600));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));
        when(sessions.findSlotsTakenByOthers(ROOM, ME, "sofa")).thenReturn(List.of(0));

        SessionStatusResponse res = service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.BREAK, "sofa", 2));

        assertThat(res.status()).isEqualTo(PresenceStatus.BREAK);
        assertThat(res.spot()).isEqualTo("sofa");
        assertThat(res.slot()).isEqualTo(1); // place 0 is someone else's
        assertThat(res.statusSince()).isEqualTo(NOW);
        assertThat(open.getLastSeenAt()).isEqualTo(NOW); // counts as a heartbeat
        // the room row is locked while counting: two requests at once are handled one after the other
        verify(rooms).findByIdForUpdate(ROOM);
    }

    @Test
    void theAskedPlaceIsGivenWhenFreeOtherwiseTheLowestFreeOne() {
        assertThat(RoomSessionService.freePlace(List.of(), 2, 1)).isEqualTo(1);
        assertThat(RoomSessionService.freePlace(List.of(1), 2, 1)).isEqualTo(0);
        assertThat(RoomSessionService.freePlace(List.of(0), 3, null)).isEqualTo(1);
        assertThat(RoomSessionService.freePlace(List.of(), 2, 5)).isEqualTo(0); // past the spot's places
        assertThatThrownBy(() -> RoomSessionService.freePlace(List.of(0, 1), 2, 0))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SPOT_TAKEN"));
    }

    // ---------- seats ----------

    @Test
    void enterGivesTheLowestFreeSeat() {
        stubRoom(RoomVisibility.PUBLIC, true);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findSeatsTaken(ROOM)).thenReturn(List.of(0, 2));
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        org.mockito.ArgumentCaptor<RoomSession> saved = org.mockito.ArgumentCaptor.forClass(RoomSession.class);
        verify(sessions).save(saved.capture());
        assertThat(saved.getValue().getSeat()).isEqualTo(1);
    }

    @Test
    void comingBackGetsTheSeatOfTheLastVisitWhenItIsFree() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession last = new RoomSession(ROOM, ME, NOW.minusSeconds(900));
        last.takeSeat(3);
        last.end(SessionEndReason.TIMEOUT, NOW.minusSeconds(300));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME)).thenReturn(Optional.of(last));
        when(sessions.findSeatsTaken(ROOM)).thenReturn(List.of(0));
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        org.mockito.ArgumentCaptor<RoomSession> saved = org.mockito.ArgumentCaptor.forClass(RoomSession.class);
        verify(sessions).save(saved.capture());
        assertThat(saved.getValue().getSeat()).isEqualTo(3); // not 1, the lowest free one
    }

    @Test
    void comingBackToATakenSeatGetsTheLowestFreeOne() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession last = new RoomSession(ROOM, ME, NOW.minusSeconds(900));
        last.takeSeat(0);
        last.end(SessionEndReason.EXIT, NOW.minusSeconds(300));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME)).thenReturn(Optional.of(last));
        when(sessions.findSeatsTaken(ROOM)).thenReturn(List.of(0));
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        org.mockito.ArgumentCaptor<RoomSession> saved = org.mockito.ArgumentCaptor.forClass(RoomSession.class);
        verify(sessions).save(saved.capture());
        assertThat(saved.getValue().getSeat()).isEqualTo(1);
    }

    @Test
    void enterAgainKeepsTheSeat() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(120));
        open.takeSeat(3);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.enter(ME, ROOM);

        assertThat(open.getSeat()).isEqualTo(3);
        verify(sessions, never()).findSeatsTaken(any());
    }

    @Test
    void fullSpotIsRefusedAndNothingChanges() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(600));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));
        when(sessions.findSlotsTakenByOthers(ROOM, ME, "hammock")).thenReturn(List.of(0));

        assertThatThrownBy(() -> service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.BREAK, "hammock", 1)))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SPOT_TAKEN"));
        assertThat(open.getStatus()).isEqualTo(PresenceStatus.IDLE);
        assertThat(open.getBreakSpot()).isNull();
    }

    @Test
    void spotCapacityDefaultsToTwo() {
        stubRoom(RoomVisibility.PUBLIC, true);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME))
                .thenReturn(Optional.of(new RoomSession(ROOM, ME, NOW.minusSeconds(600))));
        when(sessions.findSlotsTakenByOthers(ROOM, ME, "sofa")).thenReturn(List.of(0, 1));

        assertThatThrownBy(() -> service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.BREAK, "sofa", null)))
                .isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void leavingTheBreakClearsTheSpotWithoutCounting() {
        stubRoom(RoomVisibility.PUBLIC, true);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(600));
        open.changeStatus(PresenceStatus.BREAK, "sofa", 0, NOW.minusSeconds(60));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        SessionStatusResponse res = service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.AWAY, "sofa", 2));

        assertThat(res.status()).isEqualTo(PresenceStatus.AWAY);
        assertThat(res.spot()).isNull();
        verify(sessions, never()).findSlotsTakenByOthers(any(), any(), any());
    }

    @Test
    void statusWithoutAnOpenSessionIs404() {
        stubRoom(RoomVisibility.PUBLIC, true);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.FOCUS, null, null)))
                .isInstanceOfSatisfying(NotFoundException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_NOT_FOUND"));
    }

    @Test
    void statusAfterMovingToAnotherRoomIsSessionMoved() {
        stubRoom(RoomVisibility.PUBLIC, false);
        stubMovedTo(NOW.minusSeconds(30));

        assertThatThrownBy(() -> service.changeStatus(ME, ROOM, new ChangeStatusRequest(PresenceStatus.FOCUS, null, null)))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_MOVED"));
        verifyNoInteractions(race);
    }

    // ---------- race ----------

    @Test
    void aStatusChangeCountsTheFocusBeforeItAndReportsAFinishedPomodoro() {
        Room room = room(RoomVisibility.PUBLIC);
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(1500));
        open.changeStatus(PresenceStatus.FOCUS, null, null, FocusMode.POMODORO, NOW.minusSeconds(1500));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.changeStatus(ME, ROOM,
                new ChangeStatusRequest(PresenceStatus.BREAK, null, null, null, null, "25-5"));

        ArgumentCaptor<RoomSession.FocusStretch> stretch = ArgumentCaptor.forClass(RoomSession.FocusStretch.class);
        verify(race).recordFocus(eq(room), eq(ME), stretch.capture());
        assertThat(stretch.getValue().seconds()).isEqualTo(1500);
        verify(race).creditPomodoro(room, open, "25-5", NOW);
        assertThat(open.getStatus()).isEqualTo(PresenceStatus.BREAK);
        assertThat(open.getFocusCountedAt()).isNull();
    }

    @Test
    void focusCarriesTheTimerInUse() {
        stubRoom(RoomVisibility.PUBLIC, false);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(60));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.changeStatus(ME, ROOM,
                new ChangeStatusRequest(PresenceStatus.FOCUS, null, null, null, FocusMode.STOPWATCH, null));

        assertThat(open.getFocusMode()).isEqualTo(FocusMode.STOPWATCH);
        assertThat(open.getFocusCountedAt()).isEqualTo(NOW);
        verify(race, never()).creditPomodoro(any(), any(), any(), any());
    }

    @Test
    void aHeartbeatWhileFocusingCountsTheFocus() {
        Room room = room(RoomVisibility.PRIVATE);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(20));
        open.changeStatus(PresenceStatus.FOCUS, null, null, NOW.minusSeconds(20));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.heartbeat(ME, ROOM);

        verify(race).recordFocus(eq(room), eq(ME), any(RoomSession.FocusStretch.class));
        assertThat(open.getLastSeenAt()).isEqualTo(NOW);
    }

    @Test
    void aHeartbeatOutsideFocusDoesNotLookAtTheRace() {
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(20));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.heartbeat(ME, ROOM);

        verifyNoInteractions(race);
        verify(rooms, never()).findById(any());
    }

    @Test
    void exitingARaceRoomCountsTheLastFocusAndTellsTheRace() {
        Room room = raceRoom(RoomVisibility.PUBLIC);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(30));
        open.changeStatus(PresenceStatus.FOCUS, null, null, NOW.minusSeconds(30));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.exit(ME, ROOM);

        verify(race).recordFocus(eq(room), eq(ME), any(RoomSession.FocusStretch.class));
        verify(race).exited(room, ME);
        assertThat(open.isOpen()).isFalse();
    }

    @Test
    void countFocusUntilCountsTheStretchSinceTheLastHeartbeatWithoutEndingTheSession() {
        Room room = raceRoom(RoomVisibility.PRIVATE);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(40));
        open.changeStatus(PresenceStatus.FOCUS, null, null, NOW.minusSeconds(40));
        open.takeFocus(NOW.minusSeconds(25)); // the last heartbeat counted up to here
        open.touch(NOW.minusSeconds(25));

        service.countFocusUntil(open, NOW);

        verify(race).recordFocus(eq(room), eq(ME), any(RoomSession.FocusStretch.class));
        verify(focusDays).add(ME, NOW.minusSeconds(25), NOW);
        assertThat(open.isOpen()).isTrue();
        verify(race, never()).exited(any(), any());
    }

    @Test
    void countFocusUntilOnAStaleSessionCountsOnlyUpToItsLastHeartbeat() {
        Room room = raceRoom(RoomVisibility.PRIVATE);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        Instant lastSeen = NOW.minusSeconds(90_000); // older than the 86 400 s timeout
        RoomSession stale = new RoomSession(ROOM, ME, lastSeen.minusSeconds(60));
        stale.changeStatus(PresenceStatus.FOCUS, null, null, lastSeen.minusSeconds(60));
        stale.touch(lastSeen);

        service.countFocusUntil(stale, NOW);

        verify(focusDays).add(ME, lastSeen.minusSeconds(60), lastSeen);
        assertThat(stale.getEndReason()).isEqualTo(SessionEndReason.TIMEOUT);
    }

    @Test
    void enteringARaceRoomTellsTheRace() {
        Room room = raceRoom(RoomVisibility.PUBLIC);
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        stubMember(false);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        verify(race).entered(room, ME, NOW);
    }

    @Test
    void enteringClosesTheSessionInAnotherRoomAsMovedAndKeepsItsRacePoints() {
        UUID otherId = UUID.randomUUID();
        Room other = raceRoom(RoomVisibility.PUBLIC);
        org.springframework.test.util.ReflectionTestUtils.setField(other, "id", otherId);
        when(rooms.findById(otherId)).thenReturn(Optional.of(other));
        RoomSession there = new RoomSession(otherId, ME, NOW.minusSeconds(600));
        there.changeStatus(PresenceStatus.FOCUS, null, null, NOW.minusSeconds(600));
        when(sessions.findOpenByUserIdForUpdate(ME)).thenReturn(List.of(there));
        stubRoom(RoomVisibility.PUBLIC, false);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        ArgumentCaptor<RoomSession.FocusStretch> stretch = ArgumentCaptor.forClass(RoomSession.FocusStretch.class);
        verify(race).recordFocus(eq(other), eq(ME), stretch.capture());
        assertThat(stretch.getValue().seconds()).isEqualTo(600); // the focus there is counted up to now
        // moving is not exiting: the public race there keeps the points (RaceService.entered carries them
        // on when coming back within the reconnect grace)
        verify(race, never()).exited(any(), any());
        assertThat(there.isOpen()).isFalse();
        assertThat(there.getEndReason()).isEqualTo(SessionEndReason.MOVED);
        assertThat(there.getEndedAt()).isEqualTo(NOW);
        // closed and written before the new session is inserted (one open session per person, V14)
        org.mockito.InOrder order = org.mockito.Mockito.inOrder(sessions);
        order.verify(sessions).flush();
        order.verify(sessions).save(any(RoomSession.class));
    }

    @Test
    void aStaleSessionInAnotherRoomIsClosedAsTimeoutWithoutEndingTheRace() {
        UUID otherId = UUID.randomUUID();
        Room other = raceRoom(RoomVisibility.PUBLIC);
        when(rooms.findById(otherId)).thenReturn(Optional.of(other));
        Instant lastSeen = NOW.minusSeconds(2 * 86_400); // older than the timeout of this service (a day)
        RoomSession there = new RoomSession(otherId, ME, lastSeen);
        when(sessions.findOpenByUserIdForUpdate(ME)).thenReturn(List.of(there));
        stubRoom(RoomVisibility.PUBLIC, false);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));

        service.enter(ME, ROOM);

        assertThat(there.getEndReason()).isEqualTo(SessionEndReason.TIMEOUT);
        assertThat(there.getEndedAt()).isEqualTo(lastSeen);
        verify(race, never()).exited(any(), any()); // a lost connection keeps the points for the grace time
    }

    @Test
    void enteringAgainDoesNotCloseTheSessionInThisRoom() {
        stubRoom(RoomVisibility.PUBLIC, false);
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(120));
        when(sessions.findOpenByUserIdForUpdate(ME)).thenReturn(List.of(open));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));

        service.enter(ME, ROOM);

        assertThat(open.isOpen()).isTrue();
        verify(race, never()).exited(any(), any());
        verify(sessions, never()).save(any());
    }

    @Test
    void anEnterIntoAnotherRoomAtTheSameMomentIsSessionConflict() {
        stubRoom(RoomVisibility.PUBLIC, false);
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));
        doThrow(new org.springframework.dao.DataIntegrityViolationException("room_sessions_one_open_per_user_key"))
                .when(sessions).flush();

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("SESSION_CONFLICT"));
    }

    @Test
    void aCommitBonusRoomCannotBeEnteredWithoutALinkedGithub() {
        Room room = commitRoom();
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(githubLinks.existsById(ME)).thenReturn(false);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_NOT_LINKED"));
        verify(sessions, never()).save(any());
        verify(race, never()).entered(any(), any(), any());
    }

    @Test
    void aLinkedPersonEntersACommitBonusRoom() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(commitRoom()));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.save(any(RoomSession.class))).thenAnswer(inv -> inv.getArgument(0));
        when(githubLinks.existsById(ME)).thenReturn(true);

        service.enter(ME, ROOM);

        verify(sessions).save(any(RoomSession.class));
    }

    @Test
    void comingBackToAnOpenSessionAfterUnlinkingIsRefused() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(commitRoom()));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(120));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));
        when(githubLinks.existsById(ME)).thenReturn(false);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_NOT_LINKED"));
        assertThat(open.getLastSeenAt()).isEqualTo(NOW.minusSeconds(120));
    }

    @Test
    void theOwnerOfACommitBonusRoomAlsoNeedsALinkedGithub() {
        Room room = new Room("Kod", null, RoomVisibility.PUBLIC, null, 4, ME, NOW, true, true);
        org.springframework.test.util.ReflectionTestUtils.setField(room, "id", ROOM);
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        when(githubLinks.existsById(ME)).thenReturn(false);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_NOT_LINKED"));
        verify(sessions, never()).save(any());
    }

    @Test
    void aCommitBonusRoomCannotBeEnteredWithoutTheGithubApp() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(commitRoom()));
        when(githubLinks.existsById(ME)).thenReturn(true);
        doThrow(GithubInstallationService.notInstalled()).when(githubInstallations).requireCreditable(ME);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_APP_NOT_INSTALLED"));
        verify(sessions, never()).save(any());
        verify(race, never()).entered(any(), any(), any());
    }

    @Test
    void comingBackToAnOpenSessionAfterRemovingTheGithubAppIsRefused() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(commitRoom()));
        RoomSession open = new RoomSession(ROOM, ME, NOW.minusSeconds(120));
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.of(open));
        when(githubLinks.existsById(ME)).thenReturn(true);
        doThrow(GithubInstallationService.notInstalled()).when(githubInstallations).requireCreditable(ME);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_APP_NOT_INSTALLED"));
        assertThat(open.getLastSeenAt()).isEqualTo(NOW.minusSeconds(120));
    }

    @Test
    void enteringWithoutALinkIsAnsweredBeforeTheGithubApp() {
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(commitRoom()));
        when(githubLinks.existsById(ME)).thenReturn(false);

        assertThatThrownBy(() -> service.enter(ME, ROOM))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_NOT_LINKED"));
        verify(githubInstallations, never()).requireCreditable(any());
    }

    private static Room commitRoom() {
        Room room = new Room("Kod", null, RoomVisibility.PUBLIC, null, 4, UUID.randomUUID(), NOW, true, true);
        org.springframework.test.util.ReflectionTestUtils.setField(room, "id", ROOM);
        return room;
    }

    private static Room raceRoom(RoomVisibility visibility) {
        Room room = new Room("Algoritma", null, visibility,
                visibility == RoomVisibility.PRIVATE ? "CODE2345" : null, 4, UUID.randomUUID(), NOW, true);
        org.springframework.test.util.ReflectionTestUtils.setField(room, "id", ROOM);
        return room;
    }

    /**
     * No open session in ROOM, the last visit there ended because ME entered another room, and ME's session in
     * that other room was last seen at {@code otherLastSeen}. Returns that other room's id.
     */
    private UUID stubMovedTo(Instant otherLastSeen) {
        UUID other = UUID.randomUUID();
        when(sessions.findByRoomIdAndUserIdAndEndedAtIsNull(ROOM, ME)).thenReturn(Optional.empty());
        when(sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(ROOM, ME))
                .thenReturn(Optional.of(ended(ROOM, SessionEndReason.MOVED)));
        when(sessions.findByUserIdAndEndedAtIsNull(ME)).thenReturn(List.of(new RoomSession(other, ME, otherLastSeen)));
        return other;
    }

    /** ME's visit to the room that started ten minutes ago and ended a minute ago for that reason. */
    private static RoomSession ended(UUID roomId, SessionEndReason reason) {
        RoomSession session = new RoomSession(roomId, ME, NOW.minusSeconds(600));
        session.end(reason, NOW.minusSeconds(60));
        return session;
    }

    private void stubRoom(RoomVisibility visibility, boolean member) {
        Room room = room(visibility);
        when(rooms.findByIdForUpdate(ROOM)).thenReturn(Optional.of(room));
        stubMember(member);
    }

    private void stubRoomForRead(RoomVisibility visibility, boolean member) {
        Room room = room(visibility);
        when(rooms.findById(ROOM)).thenReturn(Optional.of(room));
        stubMember(member);
    }

    // ME as a member at seat 2 (only private rooms have members)
    private void stubMember(boolean member) {
        when(members.existsByRoomIdAndUserId(ROOM, ME)).thenReturn(member);
        when(members.findByRoomIdAndUserId(ROOM, ME))
                .thenReturn(member ? Optional.of(new RoomMember(ROOM, ME, RoomRole.MEMBER, NOW, 2)) : Optional.empty());
    }

    private static Room room(RoomVisibility visibility) {
        Room room = new Room("Algoritma", null, visibility,
                visibility == RoomVisibility.PRIVATE ? "CODE2345" : null, 4, UUID.randomUUID(), NOW);
        try {
            java.lang.reflect.Field id = Room.class.getDeclaredField("id");
            id.setAccessible(true);
            id.set(room, ROOM);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
        return room;
    }
}
