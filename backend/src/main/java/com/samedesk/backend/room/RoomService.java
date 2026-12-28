package com.samedesk.backend.room;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.github.GithubInstallationService;
import com.samedesk.backend.github.GithubLinkRepository;
import com.samedesk.backend.github.GithubLinkService;
import com.samedesk.backend.github.GithubProperties;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.realtime.AfterCommit;
import com.samedesk.backend.realtime.RoomEventPublisher;
import com.samedesk.backend.realtime.UserEventPublisher;
import com.samedesk.backend.realtime.UserQueue;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Business rules for rooms: create, list, read, edit, renew the invite code, preview an invite, join, leave and
 * delete; hand the room to another person. Kicking and banning: RoomModerationService.
 *
 * Public rooms have no members: anyone enters while there is a free seat, works and leaves
 * (RoomSessionService). Private (invite) rooms keep members: you join once with the invite code and stay
 * a member (shown as away when not inside) until you leave. Limits: a user owns at most
 * {@link #MAX_OWNED_ROOMS} rooms and is a member of at most {@link #MAX_JOINED_ROOMS} other people's
 * private rooms; past them the request is refused and the client asks to delete or leave a room.
 */
@Service
public class RoomService {

    static final int DEFAULT_MAX_MEMBERS = 8;
    static final String ROOM_NOT_FOUND = "ROOM_NOT_FOUND";
    public static final int MAX_OWNED_ROOMS = 3;
    /** GET /rooms page size: the default is also the maximum, so a client that sends no size keeps getting up to this many. */
    public static final int MAX_PAGE_SIZE = 100;
    public static final int MAX_JOINED_ROOMS = 5;

    /** No 0/O/1/I so a code read aloud or typed by hand is harder to get wrong. */
    private static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 8;

    /** Advisory lock key of an account: ownership transfer and account deletion of one person never overlap. */
    public static String accountLockKey(UUID userId) {
        return "account:" + userId;
    }

    /** Lobby event types (/topic/lobby); a changed room reuses ROOM_UPDATED. */
    public static final String LOBBY_ROOM_OPENED = "ROOM_OPENED";
    public static final String LOBBY_ROOM_CLOSED = "ROOM_CLOSED";

    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomSessionRepository sessions;
    private final RoomBanRepository bans;
    private final UserRepository users;
    private final RoomEventPublisher events;
    private final UserEventPublisher userEvents;
    private final RaceService race;
    private final GithubLinkRepository githubLinks;
    private final GithubProperties github;
    private final GithubInstallationService githubInstallations;
    private final EmailVerificationGate verifiedEmail;
    private final RoomSessionService roomSessions;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public RoomService(RoomRepository rooms, RoomMemberRepository members, RoomSessionRepository sessions,
                       RoomBanRepository bans, UserRepository users, RoomEventPublisher events, UserEventPublisher userEvents,
                       RaceService race, GithubLinkRepository githubLinks, GithubProperties github,
                       GithubInstallationService githubInstallations, EmailVerificationGate verifiedEmail,
                       RoomSessionService roomSessions, Clock clock) {
        this.rooms = rooms;
        this.members = members;
        this.sessions = sessions;
        this.bans = bans;
        this.users = users;
        this.events = events;
        this.userEvents = userEvents;
        this.race = race;
        this.githubLinks = githubLinks;
        this.github = github;
        this.githubInstallations = githubInstallations;
        this.verifiedEmail = verifiedEmail;
        this.roomSessions = roomSessions;
        this.clock = clock;
    }

    /**
     * The caller becomes the OWNER. A private room also gets the owner as its first member (seat 0).
     * 409 ROOM_LIMIT when the caller already created MAX_OWNED_ROOMS rooms. The commit bonus is kept only
     * together with the race, needs GitHub linking set up on the server (409 GITHUB_NOT_CONFIGURED) and the
     * owner's linked GitHub account (409 GITHUB_NOT_LINKED). Whether the GitHub App is installed is not asked
     * here: entering the new room is (GITHUB_APP_NOT_INSTALLED), so the room is not lost while the owner installs.
     * 409 EMAIL_NOT_VERIFIED while the creator's e-mail is not verified (EmailVerificationGate).
     */
    @Transactional
    public RoomResponse create(UUID userId, CreateRoomRequest request) {
        String name = request.name().trim();
        if (name.isEmpty()) {
            throw new BusinessRuleException("ROOM_NAME_BLANK", "Room name must not be blank.");
        }
        verifiedEmail.requireVerified(userId);
        // One request at a time per person while the limit is counted, or parallel requests could all pass it.
        users.lockById(userId);
        if (rooms.countByOwnerId(userId) >= MAX_OWNED_ROOMS) {
            throw new BusinessRuleException("ROOM_LIMIT",
                    "You can create at most " + MAX_OWNED_ROOMS + " rooms. Delete one to create a new one.");
        }
        RoomVisibility visibility = request.visibility() != null ? request.visibility() : RoomVisibility.PUBLIC;
        int maxMembers = request.maxMembers() != null ? request.maxMembers() : DEFAULT_MAX_MEMBERS;
        String inviteCode = visibility == RoomVisibility.PRIVATE ? newInviteCode() : null;
        boolean raceEnabled = Boolean.TRUE.equals(request.raceEnabled());
        boolean commitBonus = raceEnabled && Boolean.TRUE.equals(request.commitBonusEnabled());
        if (commitBonus) {
            if (!github.linkingConfigured()) {
                throw GithubLinkService.notConfigured();
            }
            requireGithub(userId);
        }

        // An older site sent the theme as "theme:<name>" in the description; it is moved to its own field.
        String description = blankToNull(request.description());
        String theme = request.theme();
        String legacyTheme = RoomTheme.fromLegacyDescription(description);
        if (legacyTheme != null) {
            description = null;
            if (theme == null) {
                theme = legacyTheme;
            }
        }
        Room room = new Room(name, description, visibility, inviteCode, maxMembers, userId, clock.instant(),
                raceEnabled, commitBonus);
        room.useTheme(theme != null ? theme : RoomTheme.DEFAULT);
        room.useSharedTimer(Boolean.TRUE.equals(request.sharedTimer()));
        room = rooms.saveAndFlush(room);
        long memberCount = 0;
        if (visibility == RoomVisibility.PRIVATE) {
            members.save(new RoomMember(room.getId(), userId, RoomRole.OWNER, clock.instant(), 0));
            memberCount = 1;
        }
        if (visibility == RoomVisibility.PUBLIC) {
            RoomResponse opened = RoomResponse.of(room, 0, 0, null);
            AfterCommit.run(() -> events.publishLobby(LOBBY_ROOM_OPENED, opened));
        }
        return RoomResponse.of(room, memberCount, 0, RoomRole.OWNER);
    }

    /**
     * PUBLIC: public rooms, newest first, one page (page below 0 becomes 0, size is clamped into 1..100).
     * MINE: rooms the caller created and private rooms they are a member of; that list is short (room and join
     * limits) so it is not paged.
     */
    @Transactional(readOnly = true)
    public RoomList list(UUID userId, RoomScope scope, int page, int size) {
        return list(userId, scope, page, size, RoomQuery.ALL);
    }

    /** Same with the search of {@link RoomQuery} (PUBLIC only; MINE ignores it). */
    @Transactional(readOnly = true)
    public RoomList list(UUID userId, RoomScope scope, int page, int size, RoomQuery query) {
        if (scope == RoomScope.MINE) {
            return RoomList.whole(describe(userId, rooms.findMine(userId)));
        }
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        Page<Room> found;
        if (query == null || query.equals(RoomQuery.ALL)) {
            Sort newestFirst = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
            found = rooms.findByVisibility(RoomVisibility.PUBLIC, PageRequest.of(safePage, safeSize, newestFirst));
        } else {
            PageRequest paging = PageRequest.of(safePage, safeSize);
            found = query.sortOrDefault() == RoomSort.POPULAR
                    ? rooms.searchPublicPopular(query.namePattern(), query.raceMode(), query.available(), query.themeFilter(), paging)
                    : rooms.searchPublicNewest(query.namePattern(), query.raceMode(), query.available(), query.themeFilter(), paging);
        }
        return new RoomList(describe(userId, found.getContent()), found.getTotalElements(), safePage, safeSize);
    }

    private List<RoomResponse> describe(UUID userId, List<Room> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        Set<UUID> ids = found.stream().map(Room::getId).collect(Collectors.toSet());

        Map<UUID, Long> memberCounts = new HashMap<>();
        members.countByRoomIds(ids).forEach(c -> memberCounts.put(c.getRoomId(), c.getTotal()));
        Map<UUID, Long> inside = new HashMap<>();
        sessions.countInsideByRoomIds(ids).forEach(c -> inside.put(c.getRoomId(), c.getTotal()));
        Map<UUID, RoomRole> myRoles = new HashMap<>();
        members.findByUserIdAndRoomIdIn(userId, ids).forEach(m -> myRoles.put(m.getRoomId(), m.getRole()));

        return found.stream()
                .map(r -> RoomResponse.of(r, memberCounts.getOrDefault(r.getId(), 0L), inside.getOrDefault(r.getId(), 0L),
                        roleOf(r, userId, myRoles.get(r.getId()))))
                .toList();
    }

    /** Private rooms look like they do not exist to people who are not members. */
    @Transactional(readOnly = true)
    public RoomResponse get(UUID userId, UUID roomId) {
        Room room = rooms.findById(roomId).orElseThrow(RoomService::notFound);
        RoomRole member = members.findByRoomIdAndUserId(roomId, userId).map(RoomMember::getRole).orElse(null);
        if (room.getVisibility() == RoomVisibility.PRIVATE && member == null) {
            throw notFound();
        }
        return RoomResponse.of(room, members.countByRoomId(roomId), sessions.countByRoomIdAndEndedAtIsNull(roomId),
                roleOf(room, userId, member));
    }

    /**
     * The owner edits the room: name, description, theme, seats, race, commit bonus and shared timer (null fields stay). Only the
     * owner (409 NOT_ROOM_OWNER; to a non-member a private room does not exist). Seats may not go below the people
     * in it now, members of a private room or people inside a public one (409 CAPACITY_BELOW_MEMBERS). Turning the
     * commit bonus on has the same checks as creating with it. The race keeps its scores when it is turned off (they
     * show again if it is turned back on within the period). ROOM_UPDATED goes to the room after the commit.
     */
    @Transactional
    public RoomResponse update(UUID userId, UUID roomId, UpdateRoomRequest request) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomService::notFound);
        requireOwner(members, room, userId, "Only the owner can change the room.");

        if (request.name() != null) {
            String name = request.name().trim();
            if (name.isEmpty()) {
                throw new BusinessRuleException("ROOM_NAME_BLANK", "Room name must not be blank.");
            }
            room.rename(name);
        }
        if (request.description() != null) {
            room.describe(blankToNull(request.description()));
        }
        if (request.theme() != null) {
            room.useTheme(request.theme());
        }
        if (request.sharedTimer() != null) {
            room.useSharedTimer(request.sharedTimer());
        }
        long memberCount = room.getVisibility() == RoomVisibility.PRIVATE ? members.countByRoomId(roomId) : 0;
        long inside = sessions.countByRoomIdAndEndedAtIsNull(roomId);
        if (request.maxMembers() != null) {
            long taken = room.getVisibility() == RoomVisibility.PRIVATE ? memberCount : inside;
            if (request.maxMembers() < taken) {
                throw new BusinessRuleException("CAPACITY_BELOW_MEMBERS",
                        "The room has " + taken + " people; seats cannot go below that.", Map.of("current", taken));
            }
            room.resize(request.maxMembers());
        }
        if (request.raceEnabled() != null || request.commitBonusEnabled() != null) {
            boolean raceOn = request.raceEnabled() != null ? request.raceEnabled() : room.isRaceEnabled();
            boolean bonusOn = raceOn && (request.commitBonusEnabled() != null
                    ? request.commitBonusEnabled() : room.isCommitBonusEnabled());
            if (bonusOn && !room.isCommitBonusEnabled()) {
                if (!github.linkingConfigured()) {
                    throw GithubLinkService.notConfigured();
                }
                requireGithub(userId);
            }
            room.setRace(raceOn, bonusOn);
        }
        rooms.flush();
        RoomUpdatedEvent event = RoomUpdatedEvent.of(room);
        AfterCommit.run(() -> events.publish(roomId.toString(), RoomUpdatedEvent.TYPE, event));
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            RoomResponse changed = RoomResponse.of(room, 0, inside, null);
            AfterCommit.run(() -> events.publishLobby(RoomUpdatedEvent.TYPE, changed));
        }
        return RoomResponse.of(room, memberCount, inside, RoomRole.OWNER);
    }

    /**
     * Public room: nothing to join (there are no members), the room is returned as is; entering it is
     * RoomSessionService.enter. Private room: adds the caller as a MEMBER with a desk seat. Joining a room
     * you already belong to changes nothing. A wrong invite code gives ROOM_NOT_FOUND, a full room
     * ROOM_FULL, MAX_JOINED_ROOMS reached JOIN_LIMIT. The room row is locked while counting, so the
     * last seat cannot be taken twice. A commit-bonus room needs a linked GitHub account (409
     * GITHUB_NOT_LINKED), the owner too; for a private room this is checked after the invite code.
     * Someone the owner banned is refused (409 BANNED_FROM_ROOM); for a private room after the invite code, so a
     * banned person cannot learn more than a stranger with a wrong code. Then 409 EMAIL_NOT_VERIFIED while the
     * caller's e-mail is not verified (a member already in stays one).
     */
    @Transactional
    public RoomResponse join(UUID userId, UUID roomId, String inviteCode) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomService::notFound);
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            RoomSessionService.requireNotBanned(bans, roomId, userId);
            verifiedEmail.requireVerified(userId);
            requireGithub(room, userId);
            return RoomResponse.of(room, 0, sessions.countByRoomIdAndEndedAtIsNull(roomId), roleOf(room, userId, null));
        }

        RoomMember existing = members.findByRoomIdAndUserId(roomId, userId).orElse(null);
        if (existing != null) {
            requireGithub(room, userId);
            return RoomResponse.of(room, members.countByRoomId(roomId), sessions.countByRoomIdAndEndedAtIsNull(roomId),
                    existing.getRole());
        }
        if (!inviteCodeMatches(room.getInviteCode(), inviteCode)) {
            throw notFound(); // same answer as an unknown room: ids cannot be probed
        }
        RoomSessionService.requireNotBanned(bans, roomId, userId);
        verifiedEmail.requireVerified(userId);
        requireGithub(room, userId);
        long count = members.countByRoomId(roomId);
        if (count >= room.getMaxMembers()) {
            throw new BusinessRuleException("ROOM_FULL", "Room is full.");
        }
        // The room is locked above; the person's row is locked now, so parallel joins of the same person into
        // different rooms are counted one after the other (always room first, then user: no lock cycle).
        users.lockById(userId);
        if (members.countByUserIdAndRole(userId, RoomRole.MEMBER) >= MAX_JOINED_ROOMS) {
            throw new BusinessRuleException("JOIN_LIMIT",
                    "You can be in at most " + MAX_JOINED_ROOMS + " invite rooms. Leave one to join a new one.");
        }

        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        int seat = RoomSessionService.freeSeat(members.findSeats(roomId));
        members.save(new RoomMember(roomId, userId, RoomRole.MEMBER, clock.instant(), seat));
        // After the commit, so clients never hear about a join that was rolled back.
        MemberJoinedEvent event = new MemberJoinedEvent(roomId, userId, user.getUsername(), RoomRole.MEMBER,
                user.getDisplayName());
        AfterCommit.run(() -> events.publish(roomId.toString(), MemberJoinedEvent.TYPE, event));
        return RoomResponse.of(room, count + 1, sessions.countByRoomIdAndEndedAtIsNull(roomId), RoomRole.MEMBER);
    }

    /**
     * Joins the private room the invite code belongs to. Same rules as {@link #join}. An unknown code gives
     * ROOM_NOT_FOUND. Case and spaces are forgiven (codes are typed by hand). Public rooms have no code.
     */
    @Transactional
    public RoomResponse joinByCode(UUID userId, String inviteCode) {
        String code = normalizeCode(inviteCode);
        Room room = rooms.findByInviteCode(code).orElseThrow(RoomService::notFound);
        return join(userId, room.getId(), code);
    }

    /**
     * The owner renews a private room's invite code: the old code stops working at once (joining with it gives
     * ROOM_NOT_FOUND), members stay. Only the owner (409 NOT_ROOM_OWNER; to a non-member a private room does not
     * exist). A public room has no code (409 ROOM_NOT_PRIVATE). INVITE_CODE_RENEWED goes to the owner's own queue
     * after the commit, so their other tabs show the new code.
     */
    @Transactional
    public RoomResponse renewInviteCode(UUID userId, UUID roomId) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomService::notFound);
        requireOwner(members, room, userId, "Only the owner can renew the invite code.");
        if (room.getVisibility() != RoomVisibility.PRIVATE) {
            throw new BusinessRuleException("ROOM_NOT_PRIVATE", "A public room has no invite code.");
        }
        // The old code is still in the table, so newInviteCode never hands it out again.
        room.replaceInviteCode(newInviteCode());
        rooms.flush();
        InviteCodeRenewedEvent event = new InviteCodeRenewedEvent(roomId, room.getInviteCode());
        AfterCommit.run(() -> userEvents.publish(UserQueue.ROOMS, userId, InviteCodeRenewedEvent.TYPE, event));
        return RoomResponse.of(room, members.countByRoomId(roomId), sessions.countByRoomIdAndEndedAtIsNull(roomId),
                RoomRole.OWNER);
    }

    /**
     * The owner hands the room to another person in it: a private room's member, or someone inside a public room now
     * (public rooms have no members); anyone else gives 404 MEMBER_NOT_FOUND. The old owner stays (a private room's
     * MEMBER, their open visit and scores untouched); only the new owner can give the room back. rooms.owner_id and
     * the OWNER membership change together.
     *
     * Refused: 409 TRANSFER_TO_SELF, TARGET_ACCOUNT_DELETED, TARGET_BANNED, TARGET_ROOM_LIMIT (the target already owns
     * MAX_OWNED_ROOMS rooms) and OWNER_JOIN_LIMIT (a private room: the old owner is already a member of
     * MAX_JOINED_ROOMS other invite rooms). Only the owner (409 NOT_ROOM_OWNER; to a non-member a private room does
     * not exist), so of two transfers at once the second is refused.
     *
     * Locks, always in this order: both accounts' advisory locks (account deletion takes the same one), the room row
     * (as join, leave, kick and delete do), then both user rows (the room and join limits). Ids in one order, so two
     * transfers between the same two people cannot block each other.
     *
     * After the commit ROOM_UPDATED (with the new ownerId, never the invite code) goes to the room, and for a public
     * room to the lobby; ROOM_OWNER_CHANGED goes to both people's own queues, for their tabs outside the room.
     */
    @Transactional
    public RoomResponse transferOwnership(UUID userId, UUID roomId, UUID targetId) {
        List<UUID> people = Stream.of(userId, targetId).distinct().sorted().toList();
        people.forEach(id -> users.lockByKey(accountLockKey(id)));
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomService::notFound);
        requireOwner(members, room, userId, "Only the owner can transfer the room.");
        if (targetId.equals(userId)) {
            throw new BusinessRuleException("TRANSFER_TO_SELF", "You already own this room.");
        }
        User target = users.findById(targetId).orElseThrow(RoomService::targetNotInRoom);
        if (target.getDeletedAt() != null) {
            throw new BusinessRuleException("TARGET_ACCOUNT_DELETED", "This account has been deleted.");
        }
        if (bans.existsByRoomIdAndUserId(roomId, targetId)) {
            throw new BusinessRuleException("TARGET_BANNED", "This person is banned from the room.");
        }
        boolean invite = room.getVisibility() == RoomVisibility.PRIVATE;
        RoomMember newOwner = null;
        if (invite) {
            newOwner = members.findByRoomIdAndUserId(roomId, targetId).orElseThrow(RoomService::targetNotInRoom);
        } else if (!roomSessions.inside(roomId, targetId)) {
            throw targetNotInRoom();
        }

        people.forEach(users::lockById);
        if (rooms.countByOwnerId(targetId) >= MAX_OWNED_ROOMS) {
            throw new BusinessRuleException("TARGET_ROOM_LIMIT",
                    "This person already owns " + MAX_OWNED_ROOMS + " rooms.");
        }
        if (invite) {
            if (members.countByUserIdAndRole(userId, RoomRole.MEMBER) >= MAX_JOINED_ROOMS) {
                throw new BusinessRuleException("OWNER_JOIN_LIMIT", "You are already a member of " + MAX_JOINED_ROOMS
                        + " invite rooms, so you cannot stay in this one as a member. Leave one first.");
            }
            RoomMember oldOwner = members.findByRoomIdAndUserId(roomId, userId)
                    .orElseThrow(() -> new IllegalStateException("Private room without its owner's membership"));
            // Written first: the database allows only one OWNER membership per room at any moment.
            oldOwner.changeRole(RoomRole.MEMBER);
            members.flush();
            newOwner.changeRole(RoomRole.OWNER);
        }
        room.transferTo(targetId);
        rooms.flush();

        long memberCount = invite ? members.countByRoomId(roomId) : 0;
        long inside = sessions.countByRoomIdAndEndedAtIsNull(roomId);
        RoomUpdatedEvent updated = RoomUpdatedEvent.of(room);
        RoomOwnerChangedEvent personal = new RoomOwnerChangedEvent(roomId, room.getName(), targetId);
        AfterCommit.run(() -> {
            events.publish(roomId.toString(), RoomUpdatedEvent.TYPE, updated);
            people.forEach(id -> userEvents.publish(UserQueue.ROOMS, id, RoomOwnerChangedEvent.TYPE, personal));
        });
        if (!invite) {
            RoomResponse changed = RoomResponse.of(room, 0, inside, null);
            AfterCommit.run(() -> events.publishLobby(RoomUpdatedEvent.TYPE, changed));
        }
        return RoomResponse.of(room, memberCount, inside, invite ? RoomRole.MEMBER : null);
    }

    /**
     * What an invite link shows before joining (no sign-in needed): name, theme, members and seats, race and commit
     * bonus. A code that is malformed, unknown or renewed gives ROOM_NOT_FOUND; a malformed one is refused before
     * the database is asked. Guessing is slowed per IP (app.rate-limit.read-limits).
     */
    @Transactional(readOnly = true)
    public InvitePreviewResponse invitePreview(String inviteCode) {
        String code = normalizeCode(inviteCode);
        if (!isWellFormedCode(code)) {
            throw notFound();
        }
        Room room = rooms.findByInviteCode(code).orElseThrow(RoomService::notFound);
        return InvitePreviewResponse.of(room, members.countByRoomId(room.getId()));
    }

    /**
     * Gives up membership of a private room: the open session (if any) ends with LEFT_ROOM and MEMBER_LEFT
     * is published. The OWNER cannot leave (409 OWNER_CANNOT_LEAVE; they hand the room over or delete it).
     * Public rooms have no membership: nothing changes. Leaving a private room you are not in looks like
     * the room does not exist.
     */
    @Transactional
    public void leave(UUID userId, UUID roomId) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomService::notFound);
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            return;
        }
        RoomMember member = members.findByRoomIdAndUserId(roomId, userId).orElseThrow(RoomService::notFound);
        if (member.getRole() == RoomRole.OWNER) {
            throw new BusinessRuleException("OWNER_CANNOT_LEAVE", "The owner cannot leave the room. Transfer the ownership or delete it instead.");
        }

        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        Instant left = clock.instant();
        sessions.findByRoomIdAndUserIdAndEndedAtIsNull(roomId, userId).ifPresent(s -> {
            roomSessions.countFocusUntil(s, left); // the focus since the last heartbeat still counts
            s.end(SessionEndReason.LEFT_ROOM, left);
        });
        members.delete(member);
        race.left(roomId, userId);

        MemberLeftEvent event = new MemberLeftEvent(roomId, userId, user.getUsername(), member.getRole(),
                user.getDisplayName());
        AfterCommit.run(() -> events.publish(roomId.toString(), MemberLeftEvent.TYPE, event));
    }

    /**
     * Deletes the room. Only the owner can (409 NOT_ROOM_OWNER); for a non-member a private room looks like it
     * does not exist. The row is kept (soft delete, V15): open visits are closed, memberships are removed, past
     * visits, race scores, focus spans and commit credits stay as history. ROOM_DELETED is published after the
     * commit, so people inside go back to the lobby.
     */
    @Transactional
    public void delete(UUID userId, UUID roomId) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomService::notFound);
        requireOwner(members, room, userId, "Only the owner can delete the room.");
        Instant now = clock.instant();
        sessions.findByRoomIdAndEndedAtIsNull(roomId).forEach(s -> {
            roomSessions.countFocusUntil(s, now); // everyone's focus since their last heartbeat still counts
            s.end(SessionEndReason.LEFT_ROOM, now);
        });
        members.deleteByRoomId(roomId);
        room.markDeleted(now);
        RoomDeletedEvent event = new RoomDeletedEvent(roomId);
        AfterCommit.run(() -> events.publish(roomId.toString(), RoomDeletedEvent.TYPE, event));
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            AfterCommit.run(() -> events.publishLobby(LOBBY_ROOM_CLOSED, event));
        }
    }

    /**
     * When the room has the commit bonus: 409 GITHUB_NOT_LINKED without a linked GitHub account, then 409
     * GITHUB_APP_NOT_INSTALLED when the GitHub App is known not to be installed on it and no user token is kept
     * for late commit credit (unknown does not block).
     */
    private void requireGithub(Room room, UUID userId) {
        if (room.isCommitBonusEnabled()) {
            requireGithub(userId);
            githubInstallations.requireCreditable(userId);
        }
    }

    private void requireGithub(UUID userId) {
        if (!githubLinks.existsById(userId)) {
            throw GithubLinkService.notLinked();
        }
    }

    /** 409 NOT_ROOM_OWNER for anyone but the owner; a private room looks missing (404) to a non-member. */
    static void requireOwner(RoomMemberRepository members, Room room, UUID userId, String message) {
        if (!room.getOwnerId().equals(userId)) {
            if (room.getVisibility() == RoomVisibility.PRIVATE && !members.existsByRoomIdAndUserId(room.getId(), userId)) {
                throw notFound();
            }
            throw new BusinessRuleException("NOT_ROOM_OWNER", message);
        }
    }

    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }

    /** OWNER for the owner, MEMBER for a private room's member, otherwise null. */
    private static RoomRole roleOf(Room room, UUID userId, RoomRole membership) {
        if (room.getOwnerId().equals(userId)) {
            return RoomRole.OWNER;
        }
        return membership;
    }

    private String newInviteCode() {
        String code;
        do {
            StringBuilder sb = new StringBuilder(CODE_LENGTH);
            for (int i = 0; i < CODE_LENGTH; i++) {
                sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
            }
            code = sb.toString();
        } while (rooms.existsByInviteCode(code));
        return code;
    }

    private static boolean inviteCodeMatches(String expected, String given) {
        if (expected == null || given == null) {
            return false;
        }
        // Constant-time compare, so response time does not leak how much of the code was right.
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                normalizeCode(given).getBytes(StandardCharsets.UTF_8));
    }

    /**
     * CODE_LENGTH letters and digits (A-Z, 0-9): the shape of every code the server has made. Not narrowed to
     * CODE_ALPHABET, so a code made before that alphabet would still be found.
     */
    static boolean isWellFormedCode(String code) {
        return code.length() == CODE_LENGTH
                && code.chars().allMatch(c -> (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9'));
    }

    /** Spaces removed, upper case. Locale.ROOT: on a Turkish JVM "i" must not become "İ". */
    static String normalizeCode(String code) {
        return code == null ? "" : code.replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
    }

    private static NotFoundException targetNotInRoom() {
        return new NotFoundException(RoomModerationService.MEMBER_NOT_FOUND, "This person is not in the room.");
    }

    private static NotFoundException notFound() {
        return new NotFoundException(ROOM_NOT_FOUND, "Room not found.");
    }
}
