package com.samedesk.backend.room;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.github.GithubInstallationService;
import com.samedesk.backend.github.GithubLinkRepository;
import com.samedesk.backend.github.GithubLinkService;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.stats.FocusDays;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who is inside a room right now, and for how long: enter, heartbeat, exit, list, and the
 * clean-up of sessions whose connection was lost.
 *
 * Public room: anyone signed in enters while a seat is free (ROOM_FULL otherwise). Private room: only
 * members enter, at their member seat; a member who is not inside is listed as away. Joining a private
 * room (membership) is RoomService's job.
 *
 * A session whose last heartbeat is older than the timeout is over even if the sweeper has not closed it
 * yet (the server was asleep or restarting): every call closes it first, the way the sweeper does, so focus
 * time is never counted across the gap. One uninterrupted FOCUS stretch counts at most
 * {@code app.room-sessions.max-focus-minutes}; after that the server sets the person IDLE itself.
 */
@Service
public class RoomSessionService {

    static final String SESSION_NOT_FOUND = "SESSION_NOT_FOUND";
    static final String SESSION_MOVED = "SESSION_MOVED";
    static final String SPOT_TAKEN = "SPOT_TAKEN";
    static final String SESSION_CONFLICT = "SESSION_CONFLICT";
    static final String REMOVED_FROM_ROOM = "REMOVED_FROM_ROOM";
    static final String BANNED_FROM_ROOM = "BANNED_FROM_ROOM";
    /** Most break spots have two places (frontend AvatarCrowd); used when the client does not say. */
    static final int DEFAULT_SPOT_CAPACITY = 2;

    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomSessionRepository sessions;
    private final RoomBanRepository bans;
    private final UserBlockService blocks;
    private final RaceService race;
    private final FocusDays focusDays;
    private final GithubLinkRepository githubLinks;
    private final GithubInstallationService githubInstallations;
    private final EmailVerificationGate verifiedEmail;
    private final Clock clock;
    private final Duration timeout;
    private final Duration maxFocus;

    public RoomSessionService(RoomRepository rooms, RoomMemberRepository members,
                              RoomSessionRepository sessions, RoomBanRepository bans, UserBlockService blocks,
                              RaceService race, FocusDays focusDays,
                              GithubLinkRepository githubLinks,
                              GithubInstallationService githubInstallations, EmailVerificationGate verifiedEmail,
                              Clock clock,
                              @Value("${app.room-sessions.timeout-seconds:60}") long timeoutSeconds,
                              @Value("${app.room-sessions.max-focus-minutes:240}") long maxFocusMinutes) {
        this.rooms = rooms;
        this.members = members;
        this.sessions = sessions;
        this.bans = bans;
        this.blocks = blocks;
        this.race = race;
        this.focusDays = focusDays;
        this.githubLinks = githubLinks;
        this.githubInstallations = githubInstallations;
        this.verifiedEmail = verifiedEmail;
        this.clock = clock;
        this.timeout = Duration.ofSeconds(timeoutSeconds);
        this.maxFocus = Duration.ofMinutes(maxFocusMinutes);
    }

    /**
     * Opens a session. If the caller already has an open one, it is kept and refreshed
     * (a page reload must not create a second row). The room row is locked so two requests
     * cannot both take the last seat or insert twice. A commit-bonus room needs a linked GitHub account
     * to come in (409 GITHUB_NOT_LINKED), the owner too, also when coming back to an open session (page
     * reload). Someone who unlinks while inside keeps working until they leave or reload; then they are refused.
     * Linked but the GitHub App known not to be installed on their account and no user token kept for late
     * commit credit: 409 GITHUB_APP_NOT_INSTALLED
     * (unknown does not block).
     *
     * A person is inside one room at a time, so the same focus time never counts in two races: their open
     * sessions in other rooms are closed first as MOVED (last focus counted; unlike {@link #exit}, a public
     * race keeps the points there, so coming back within the reconnect grace carries on; a stale one closes
     * as TIMEOUT, the way {@link #liveSession} does). The old room's heartbeats then answer 409 SESSION_MOVED
     * (see {@link #noOpenSession}), so a second tab stops instead of entering back. If two enters of the same
     * person into different rooms race each other, the one-open-session index (V14) refuses the second:
     * 409 SESSION_CONFLICT, the client enters again.
     *
     * Someone the owner banned is refused (409 BANNED_FROM_ROOM), in a public room too. So is an account whose e-mail
     * is not verified (409 EMAIL_NOT_VERIFIED, EmailVerificationGate): throwaway accounts cannot fill the rooms.
     */
    @Transactional
    public RoomSessionResponse enter(UUID userId, UUID roomId) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomSessionService::roomNotFound);
        requireNotBanned(bans, roomId, userId);
        RoomMember member = room.getVisibility() == RoomVisibility.PRIVATE ? requireMember(room, userId) : null;
        verifiedEmail.requireVerified(userId);
        if (room.isCommitBonusEnabled()) {
            if (!githubLinks.existsById(userId)) {
                throw GithubLinkService.notLinked();
            }
            githubInstallations.requireCreditable(userId);
        }

        Instant now = clock.instant();
        exitOtherRooms(roomId, userId, now);
        RoomSession session = liveSession(roomId, userId, now);
        if (session == null) {
            session = new RoomSession(roomId, userId, now);
            if (member != null) {
                session.takeSeat(member.getSeat());
            } else {
                List<Integer> taken = sessions.findSeatsTaken(roomId);
                if (taken.size() >= room.getMaxMembers()) {
                    throw new BusinessRuleException("ROOM_FULL", "Room is full.");
                }
                // back in the room (left, or the connection dropped and timed out): the seat of the last
                // visit if it is still free, so people do not change desks; otherwise the lowest free one
                Integer previous = sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(roomId, userId)
                        .map(RoomSession::getSeat).orElse(null);
                session.takeSeat(previous != null && previous < room.getMaxMembers() && !taken.contains(previous)
                        ? previous : freeSeat(taken));
            }
            if (room.isRaceEnabled()) {
                race.entered(room, userId, now);
            }
            session = sessions.save(session);
            try {
                // written now, so a clash with an enter into another room at the same moment shows up here
                sessions.flush();
            } catch (DataIntegrityViolationException e) {
                throw new BusinessRuleException(SESSION_CONFLICT,
                        "You entered another room at the same moment. Try again.");
            }
        } else {
            session.touch(now);
            if (session.getSeat() == null) {
                // opened before seats existed: give one now
                session.takeSeat(member != null ? member.getSeat() : freeSeat(sessions.findSeatsTaken(roomId)));
            }
        }
        return RoomSessionResponse.of(session);
    }

    /**
     * Lowest desk seat nobody inside holds. Only members can be inside and a room has at most
     * maxMembers members, so the result is always below maxMembers.
     */
    static int freeSeat(List<Integer> taken) {
        int seat = 0;
        while (taken.contains(seat)) {
            seat++;
        }
        return seat;
    }

    /**
     * Keeps the open session alive and, while focusing, counts the focus time for the race.
     * Without an open session: 404 SESSION_NOT_FOUND (it may have timed out; a stale one is closed first and
     * that is kept, the client then enters again), or 409 SESSION_MOVED when the person went to another
     * room (see {@link #noOpenSession}).
     */
    @Transactional(noRollbackFor = NotFoundException.class)
    public void heartbeat(UUID userId, UUID roomId) {
        Instant now = clock.instant();
        RoomSession session = liveSession(roomId, userId, now);
        if (session == null) {
            throw noOpenSession(roomId, userId, now);
        }
        recordFocus(roomId, userId, session.takeFocus(now, maxFocus));
        session.touch(now);
    }

    /**
     * Sets what the caller is doing in the room (IDLE, FOCUS, BREAK, AWAY) and, on a break, at which
     * spot and place. The server hands out the places of a spot (the one asked for if free, otherwise
     * the lowest free one), so every screen shows each person in the same place. If the others already
     * fill the spot, 409 SPOT_TAKEN and nothing changes (the client picks another spot). The room row is
     * locked while counting, so two people who pick the same place at the same moment are handled one
     * after the other. Without an open session 404 SESSION_NOT_FOUND, or 409 SESSION_MOVED (see
     * {@link #noOpenSession}). Counts as a heartbeat.
     *
     * Race: the focus time up to now is counted with the old status first. FOCUS carries the timer in use
     * (mode). completedPreset reports a pomodoro that just ran out; it earns its bonus only when the server
     * counted enough focus time for it (see RaceService.creditPomodoro).
     */
    @Transactional(noRollbackFor = NotFoundException.class)
    public SessionStatusResponse changeStatus(UUID userId, UUID roomId, ChangeStatusRequest request) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomSessionService::roomNotFound);
        Instant seen = clock.instant();
        RoomSession session = liveSession(roomId, userId, seen);
        if (session == null) {
            throw noOpenSession(roomId, userId, seen);
        }

        String spot = request.status() == PresenceStatus.BREAK ? request.spot() : null;
        Integer slot = null;
        if (spot != null) {
            int capacity = request.spotCapacity() != null ? request.spotCapacity() : DEFAULT_SPOT_CAPACITY;
            slot = freePlace(sessions.findSlotsTakenByOthers(roomId, userId, spot), capacity, request.slot());
        }
        Instant now = clock.instant();
        RoomSession.FocusStretch stretch = session.takeFocus(now, maxFocus);
        addFocusDays(userId, stretch);
        race.recordFocus(room, userId, stretch);
        if (request.completedPreset() != null) {
            race.creditPomodoro(room, session, request.completedPreset(), now);
        }
        session.changeStatus(request.status(), spot, slot, request.mode(), now);
        return SessionStatusResponse.of(session);
    }

    /** The preferred place if it is free, otherwise the lowest free one; SPOT_TAKEN when none is left. */
    static int freePlace(List<Integer> taken, int capacity, Integer preferred) {
        if (preferred != null && preferred < capacity && !taken.contains(preferred)) {
            return preferred;
        }
        for (int i = 0; i < capacity; i++) {
            if (!taken.contains(i)) {
                return i;
            }
        }
        throw new BusinessRuleException(SPOT_TAKEN, "This break spot is full. Pick another one.");
    }

    /**
     * Closes the open session. Calling it with no open session does nothing. Race: an invite room counts
     * the last focus time; a public room clears your points there (exiting ends your race).
     */
    @Transactional
    public void exit(UUID userId, UUID roomId) {
        Instant now = clock.instant();
        RoomSession session = liveSession(roomId, userId, now);
        if (session == null) {
            return;
        }
        close(session, now, SessionEndReason.EXIT);
    }

    /**
     * The owner kicked or banned the person (RoomModerationService; the room row is locked there): their open
     * session here closes as KICKED, focus up to now counted, and a public race clears their points as on exit.
     * Their heartbeat then answers 409 REMOVED_FROM_ROOM (see {@link #noOpenSession}). Returns whether the person
     * was inside (a stale session closes as TIMEOUT and counts as not inside).
     */
    @Transactional
    public boolean kickOut(UUID roomId, UUID userId) {
        Instant now = clock.instant();
        RoomSession session = liveSession(roomId, userId, now);
        if (session == null) {
            return false;
        }
        close(session, now, SessionEndReason.KICKED);
        return true;
    }

    /** Whether the person is inside the room now (a stale session closes as TIMEOUT and counts as not inside). */
    @Transactional
    public boolean inside(UUID roomId, UUID userId) {
        return liveSession(roomId, userId, clock.instant()) != null;
    }

    /**
     * Counts the focus a still-open session has not had counted yet (since its last heartbeat) into the daily
     * summary and the race, up to now. For callers that end the session themselves (leaving a private room, deleting
     * a room, account deletion) and would otherwise lose it (report 2, 3.1). A stale session is closed as TIMEOUT at
     * its last heartbeat instead and counted only up to there. The caller ends the session afterwards.
     */
    @Transactional
    public void countFocusUntil(RoomSession session, Instant now) {
        if (timedOut(session, now)) {
            return;
        }
        recordFocus(session.getRoomId(), session.getUserId(), session.takeFocus(now, maxFocus));
    }

    /** 409 BANNED_FROM_ROOM when the owner banned this person from the room (V34). */
    static void requireNotBanned(RoomBanRepository bans, UUID roomId, UUID userId) {
        if (bans.existsByRoomIdAndUserId(roomId, userId)) {
            throw new BusinessRuleException(BANNED_FROM_ROOM, "The owner banned you from this room.");
        }
    }

    /**
     * Ends an open session: EXIT (on purpose), KICKED (by the owner) or MOVED (entered another room). Race: counts
     * the last focus time; EXIT and KICKED tell the race (a public room clears the points), MOVED keeps them, so
     * {@link RaceService#entered} carries them on when the person comes back within the reconnect grace.
     */
    private void close(RoomSession session, Instant now, SessionEndReason reason) {
        RoomSession.FocusStretch stretch = session.takeFocus(now, maxFocus);
        addFocusDays(session.getUserId(), stretch);
        rooms.findById(session.getRoomId()).filter(Room::isRaceEnabled).ifPresent(room -> {
            race.recordFocus(room, session.getUserId(), stretch);
            if (reason == SessionEndReason.EXIT || reason == SessionEndReason.KICKED) {
                race.exited(room, session.getUserId());
            }
        });
        session.end(reason, now);
    }

    /**
     * Closes the caller's open sessions in rooms other than this one (entering a room leaves the others):
     * a live one as MOVED, a stale one as TIMEOUT at its last heartbeat. Written at once, so the new session
     * can be inserted in this transaction (V14 allows one open session per person).
     */
    private void exitOtherRooms(UUID roomId, UUID userId, Instant now) {
        boolean closed = false;
        for (RoomSession other : sessions.findOpenByUserIdForUpdate(userId)) {
            if (other.getRoomId().equals(roomId)) {
                continue;
            }
            if (!timedOut(other, now)) {
                close(other, now, SessionEndReason.MOVED);
            }
            closed = true;
        }
        if (closed) {
            sessions.flush();
        }
    }

    /**
     * The people shown in the room. Public room (anyone signed in may look, but not someone the owner banned: 409
     * BANNED_FROM_ROOM): the people inside now. Private room (members only): every member, away when not inside.
     * Someone the caller blocked stays in the list (same seat, same count) without their free text.
     */
    @Transactional(readOnly = true)
    public List<ActiveMemberResponse> active(UUID userId, UUID roomId) {
        Room room = rooms.findById(roomId).orElseThrow(RoomSessionService::roomNotFound);
        if (room.getVisibility() == RoomVisibility.PRIVATE) {
            requireMember(room, userId);
        } else {
            requireNotBanned(bans, roomId, userId);
        }
        Set<UUID> blocked = blocks.blockedBy(userId);
        return presence(room).stream().map(m -> blocked.contains(m.userId()) ? m.withoutText() : m).toList();
    }

    /**
     * Same list without the access check, for the presence snapshots. One snapshot goes to everyone in the room, so
     * blocks are not applied here; the client leaves the text out. Empty if the room is gone.
     */
    @Transactional(readOnly = true)
    public List<ActiveMemberResponse> presence(UUID roomId) {
        return rooms.findById(roomId).map(this::presence).orElse(List.of());
    }

    private List<ActiveMemberResponse> presence(Room room) {
        if (room.getVisibility() == RoomVisibility.PRIVATE) {
            return sessions.findMemberPresence(room.getId()).stream().map(ActiveMemberResponse::of).toList();
        }
        return sessions.findActive(room.getId()).stream().map(ActiveMemberResponse::of).toList();
    }

    /**
     * Closes sessions whose last heartbeat is older than the cutoff (reason TIMEOUT).
     * Called by RoomSessionSweeper.
     *
     * @return how many sessions were closed
     */
    @Transactional
    public int closeStale(Instant cutoff) {
        // Through the entity (R26): the rows leave FOCUS cleanly (no focus_mode / focus_counted_at left on a
        // closed session) and focus up to the last heartbeat reaches the race, like timedOut() does.
        List<RoomSession> stale = sessions.findStaleForUpdate(cutoff);
        for (RoomSession session : stale) {
            recordFocus(session.getRoomId(), session.getUserId(), session.timeOut(maxFocus));
        }
        return stale.size();
    }

    /**
     * The caller's open session in the room (row locked), or null. A stale one (last heartbeat older than
     * the timeout) is closed here as TIMEOUT at its last heartbeat, its focus counted only up to then, and
     * null is returned: the gap is never counted as time in the room.
     */
    private RoomSession liveSession(UUID roomId, UUID userId, Instant now) {
        RoomSession session = sessions.findByRoomIdAndUserIdAndEndedAtIsNull(roomId, userId).orElse(null);
        return session == null || timedOut(session, now) ? null : session;
    }

    /**
     * If the session is stale, closes it as TIMEOUT at its last heartbeat (focus counted only up to then)
     * and returns true; otherwise leaves it alone.
     */
    private boolean timedOut(RoomSession session, Instant now) {
        if (!session.isStale(now.minus(timeout))) {
            return false;
        }
        recordFocus(session.getRoomId(), session.getUserId(), session.timeOut(maxFocus));
        // written now, so a new session of the same person can be inserted in this transaction
        sessions.flush();
        return true;
    }

    /** Counted focus goes to the person's daily summary (every room) and to the room's race (race rooms). */
    private void recordFocus(UUID roomId, UUID userId, RoomSession.FocusStretch stretch) {
        if (stretch != null) {
            addFocusDays(userId, stretch);
            rooms.findById(roomId).ifPresent(room -> race.recordFocus(room, userId, stretch));
        }
    }

    /** The daily focus summary of the profile (Y9): what the server counted, in every room. */
    private void addFocusDays(UUID userId, RoomSession.FocusStretch stretch) {
        if (stretch != null) {
            focusDays.add(userId, stretch.from(), stretch.to());
        }
    }

    /**
     * The error for a call that needs an open session in this room and found none. 409 SESSION_MOVED when the
     * person's last visit here was closed because they entered another room (MOVED) and they are still inside
     * that other room (an open session whose last heartbeat is within the timeout; its id is sent as roomId):
     * the client stops instead of entering back, which would close the other room in turn. Otherwise 404 SESSION_NOT_FOUND (timed
     * out, exited, or the other room's tab is gone too): the client enters again. 409 REMOVED_FROM_ROOM when the
     * owner kicked or banned the person (last visit KICKED; banned=true while the ban lasts): the client stops and
     * does not enter back. Read only.
     */
    private RuntimeException noOpenSession(UUID roomId, UUID userId, Instant now) {
        SessionEndReason lastReason = sessions.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(roomId, userId)
                .map(RoomSession::getEndReason).orElse(null);
        if (lastReason == SessionEndReason.KICKED) {
            boolean banned = bans.existsByRoomIdAndUserId(roomId, userId);
            return new BusinessRuleException(REMOVED_FROM_ROOM,
                    banned ? "The owner banned you from this room." : "The owner removed you from this room.",
                    Map.of("banned", banned));
        }
        boolean movedAway = lastReason == SessionEndReason.MOVED;
        Instant cutoff = now.minus(timeout);
        UUID currentRoom = null;
        if (movedAway) {
            currentRoom = sessions.findByUserIdAndEndedAtIsNull(userId).stream()
                    .filter(open -> !open.getRoomId().equals(roomId) && !open.isStale(cutoff))
                    .map(RoomSession::getRoomId).findFirst().orElse(null);
        }
        if (currentRoom != null) {
            return new BusinessRuleException(SESSION_MOVED, "You are in another room now.",
                    Map.of("roomId", currentRoom));
        }
        return new NotFoundException(SESSION_NOT_FOUND, "No open session in this room.");
    }

    /** A private room's member, or 404: private rooms look like they do not exist to non-members. */
    private RoomMember requireMember(Room room, UUID userId) {
        return members.findByRoomIdAndUserId(room.getId(), userId).orElseThrow(RoomSessionService::roomNotFound);
    }

    private static NotFoundException roomNotFound() {
        return new NotFoundException(RoomService.ROOM_NOT_FOUND, "Room not found.");
    }
}
