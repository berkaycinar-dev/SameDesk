package com.samedesk.backend.room;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.realtime.AfterCommit;
import com.samedesk.backend.realtime.RoomEventPublisher;
import com.samedesk.backend.realtime.UserEventPublisher;
import com.samedesk.backend.realtime.UserQueue;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The owner's moderation: kick someone out of the room (they may come back) or ban them (they cannot join or
 * enter until the owner lifts the ban), list and lift bans. Only the owner (409 NOT_ROOM_OWNER; to a non-member a
 * private room does not exist); the owner cannot kick or ban themselves (409 OWNER_CANNOT_BE_REMOVED).
 *
 * Who can be kicked or banned: a private room's member, or someone inside a public room now (public rooms have no
 * members); anyone else gives 404 MEMBER_NOT_FOUND. The person's open visit closes as KICKED (focus up to now
 * counted), so its heartbeat answers 409 REMOVED_FROM_ROOM and the client does not enter back by itself. A private
 * room also drops the membership and its race row (as on leaving); a public race clears their points (as on exit).
 * After the commit MEMBER_REMOVED goes to the room and REMOVED_FROM_ROOM to the person's own queue.
 */
@Service
public class RoomModerationService {

    static final String MEMBER_NOT_FOUND = "MEMBER_NOT_FOUND";

    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomBanRepository bans;
    private final UserBlockService blocks;
    private final RoomSessionService roomSessions;
    private final UserRepository users;
    private final RoomEventPublisher events;
    private final UserEventPublisher userEvents;
    private final RaceService race;
    private final Clock clock;

    public RoomModerationService(RoomRepository rooms, RoomMemberRepository members, RoomBanRepository bans,
                                 UserBlockService blocks, RoomSessionService roomSessions, UserRepository users,
                                 RoomEventPublisher events, UserEventPublisher userEvents, RaceService race,
                                 Clock clock) {
        this.rooms = rooms;
        this.members = members;
        this.bans = bans;
        this.blocks = blocks;
        this.roomSessions = roomSessions;
        this.users = users;
        this.events = events;
        this.userEvents = userEvents;
        this.race = race;
        this.clock = clock;
    }

    /** Kicks the person out; they may join or enter again. */
    @Transactional
    public void kick(UUID ownerId, UUID roomId, UUID targetId) {
        remove(ownerId, roomId, targetId, false);
    }

    /** Kicks the person out and bans them until the owner lifts it. */
    @Transactional
    public void ban(UUID ownerId, UUID roomId, UUID targetId) {
        remove(ownerId, roomId, targetId, true);
    }

    /** Lifts a ban; lifting one that does not exist changes nothing. */
    @Transactional
    public void unban(UUID ownerId, UUID roomId, UUID targetId) {
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomModerationService::roomNotFound);
        RoomService.requireOwner(members, room, ownerId, "Only the owner can lift bans.");
        bans.deleteByRoomIdAndUserId(roomId, targetId);
    }

    /** The room's bans, newest first. Only the owner. Someone the owner also blocked comes without a display name. */
    @Transactional(readOnly = true)
    public List<RoomBanResponse> bans(UUID ownerId, UUID roomId) {
        Room room = rooms.findById(roomId).orElseThrow(RoomModerationService::roomNotFound);
        RoomService.requireOwner(members, room, ownerId, "Only the owner can see the bans.");
        Set<UUID> blocked = blocks.blockedBy(ownerId);
        return bans.findBanned(roomId).stream().map(RoomBanResponse::of)
                .map(b -> blocked.contains(b.userId())
                        ? new RoomBanResponse(b.userId(), b.username(), null, b.bannedAt()) : b)
                .toList();
    }

    private void remove(UUID ownerId, UUID roomId, UUID targetId, boolean banned) {
        // Locked like join and enter, so a ban cannot slip between their ban check and their insert.
        Room room = rooms.findByIdForUpdate(roomId).orElseThrow(RoomModerationService::roomNotFound);
        RoomService.requireOwner(members, room, ownerId,
                banned ? "Only the owner can ban people." : "Only the owner can remove people.");
        if (targetId.equals(room.getOwnerId())) {
            throw new BusinessRuleException("OWNER_CANNOT_BE_REMOVED", "The owner cannot be removed from the room.");
        }

        RoomRole role;
        if (room.getVisibility() == RoomVisibility.PRIVATE) {
            RoomMember member = members.findByRoomIdAndUserId(roomId, targetId).orElseThrow(RoomModerationService::notAMember);
            roomSessions.kickOut(roomId, targetId);
            members.delete(member);
            race.left(roomId, targetId);
            role = member.getRole();
        } else {
            if (!roomSessions.kickOut(roomId, targetId)) {
                throw notAMember();
            }
            role = null;
        }
        if (banned && !bans.existsByRoomIdAndUserId(roomId, targetId)) {
            bans.save(new RoomBan(roomId, targetId, clock.instant()));
        }

        String username = users.findById(targetId).map(User::getUsername).orElse(null);
        MemberRemovedEvent event = new MemberRemovedEvent(roomId, targetId, username, role);
        RemovedFromRoomEvent personal = new RemovedFromRoomEvent(roomId, room.getName(), banned);
        AfterCommit.run(() -> {
            events.publish(roomId.toString(), MemberRemovedEvent.TYPE, event);
            userEvents.publish(UserQueue.ROOMS, targetId, RemovedFromRoomEvent.TYPE, personal);
        });
    }

    private static NotFoundException notAMember() {
        return new NotFoundException(MEMBER_NOT_FOUND, "This person is not in the room.");
    }

    private static NotFoundException roomNotFound() {
        return new NotFoundException(RoomService.ROOM_NOT_FOUND, "Room not found.");
    }
}
