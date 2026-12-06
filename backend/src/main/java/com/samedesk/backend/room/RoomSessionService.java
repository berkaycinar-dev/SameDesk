package com.samedesk.backend.room;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.github.GithubInstallationService;
import com.samedesk.backend.github.GithubLinkRepository;
import com.samedesk.backend.github.GithubLinkService;
import com.samedesk.backend.race.RaceService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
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
    static final String SPOT_TAKEN = "SPOT_TAKEN";
    /** Most break spots have two places (frontend AvatarCrowd); used when the client does not say. */
    static final int DEFAULT_SPOT_CAPACITY = 2;

    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomSessionRepository sessions;
    private final RaceService race;
    private final GithubLinkRepository githubLinks;
    private final GithubInstallationService githubInstallations;
    private final Clock clock;
    private final Duration timeout;
    private final Duration maxFocus;

    public RoomSessionService(RoomRepository rooms, RoomMemberRepository members,
                              RoomSessionRepository sessions, RaceService race, GithubLinkRepository githubLinks,
                              GithubInstallationService githubInstallations, Clock clock,
                              @Value("${app.room-sessions.timeout-seconds:60}") long timeoutSeconds,
                              @Value("${app.room-sessions.max-focus-minutes:240}") long maxFocusMinutes) {
        this.rooms = rooms;
        this.members = members;
        this.sessions = sessions;
        this.race = race;
        this.githubLinks = githubLinks;
        this.githubInstallations = githubInstallations;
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
     */
    @Transactional
    public RoomSessionResponse enter(UUID userId, UUID roomId) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomSessionService::roomNotFound);
        RoomMember member = room.getVisibility() == RoomVisibility.PRIVATE ? requireMember(room, userId) : null;
        if (room.isCommitBonusEnabled()) {
            if (!githubLinks.existsById(userId)) {
                throw GithubLinkService.notLinked();
            }
            githubInstallations.requireCreditable(userId);
        }

        Instant now = clock.instant();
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
     * 404 SESSION_NOT_FOUND if there is none (it may have timed out; a stale one is closed first and that
     * is kept, the client then enters again).
     */
    @Transactional(noRollbackFor = NotFoundException.class)
    public void heartbeat(UUID userId, UUID roomId) {
        Instant now = clock.instant();
        RoomSession session = liveSession(roomId, userId, now);
        if (session == null) {
            throw sessionNotFound();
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
     * after the other. 404 SESSION_NOT_FOUND without an open session. Counts as a heartbeat.
     *
     * Race: the focus time up to now is counted with the old status first. FOCUS carries the timer in use
     * (mode). completedPreset reports a pomodoro that just ran out; it earns its bonus only when the server
     * counted enough focus time for it (see RaceService.creditPomodoro).
     */
    @Transactional(noRollbackFor = NotFoundException.class)
    public SessionStatusResponse changeStatus(UUID userId, UUID roomId, ChangeStatusRequest request) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomSessionService::roomNotFound);
        RoomSession session = liveSession(roomId, userId, clock.instant());
        if (session == null) {
            throw sessionNotFound();
        }

        String spot = request.status() == PresenceStatus.BREAK ? request.spot() : null;
        Integer slot = null;
        if (spot != null) {
            int capacity = request.spotCapacity() != null ? request.spotCapacity() : DEFAULT_SPOT_CAPACITY;
            slot = freePlace(sessions.findSlotsTakenByOthers(roomId, userId, spot), capacity, request.slot());
        }
        Instant now = clock.instant();
        race.recordFocus(room, userId, session.takeFocus(now, maxFocus));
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
        RoomSession.FocusStretch stretch = session.takeFocus(now, maxFocus);
        rooms.findById(roomId).filter(Room::isRaceEnabled).ifPresent(room -> {
            race.recordFocus(room, userId, stretch);
            race.exited(room, userId);
        });
        session.end(SessionEndReason.EXIT, now);
    }

    /**
     * The people shown in the room. Public room (anyone signed in may look): the people inside now.
     * Private room (members only): every member, away when not inside.
     */
    @Transactional(readOnly = true)
    public List<ActiveMemberResponse> active(UUID userId, UUID roomId) {
        Room room = rooms.findById(roomId).orElseThrow(RoomSessionService::roomNotFound);
        if (room.getVisibility() == RoomVisibility.PRIVATE) {
            requireMember(room, userId);
        }
        return presence(room);
    }

    /** Same list without the access check, for the presence snapshots. Empty if the room is gone. */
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
        return sessions.closeStale(cutoff, SessionEndReason.TIMEOUT);
    }

    /**
     * The caller's open session in the room (row locked), or null. A stale one (last heartbeat older than
     * the timeout) is closed here as TIMEOUT at its last heartbeat, its focus counted only up to then, and
     * null is returned: the gap is never counted as time in the room.
     */
    private RoomSession liveSession(UUID roomId, UUID userId, Instant now) {
        RoomSession session = sessions.findByRoomIdAndUserIdAndEndedAtIsNull(roomId, userId).orElse(null);
        if (session == null || !session.isStale(now.minus(timeout))) {
            return session;
        }
        recordFocus(roomId, userId, session.timeOut(maxFocus));
        // written now, so a new session of the same person can be inserted in this transaction
        sessions.flush();
        return null;
    }

    private void recordFocus(UUID roomId, UUID userId, RoomSession.FocusStretch stretch) {
        if (stretch != null) {
            rooms.findById(roomId).ifPresent(room -> race.recordFocus(room, userId, stretch));
        }
    }

    private static NotFoundException sessionNotFound() {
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
