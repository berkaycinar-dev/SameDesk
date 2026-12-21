package com.samedesk.backend.room;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomSessionRepository extends JpaRepository<RoomSession, UUID> {

    /**
     * The user's open session in the room, row locked until the transaction ends: a heartbeat and a status
     * change of the same person run one after the other, so the race never counts the same focus seconds
     * twice. Callers that also lock the room take the room first (enter, changeStatus, leave).
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<RoomSession> findByRoomIdAndUserIdAndEndedAtIsNull(UUID roomId, UUID userId);

    /** Every room the person is inside now (at most one since V14). */
    List<RoomSession> findByUserIdAndEndedAtIsNull(UUID userId);

    /** Rooms with at least one open visit (the samedesk.rooms.active metric). */
    @Query("select count(distinct s.roomId) from RoomSession s where s.endedAt is null")
    long countActiveRooms();

    /** Everyone inside the room now (open visits). */
    List<RoomSession> findByRoomIdAndEndedAtIsNull(UUID roomId);

    /**
     * Same, rows locked until the transaction ends: enter closes the person's sessions in other rooms, and a
     * heartbeat or exit of the same session waits instead of counting the same focus seconds twice.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from RoomSession s where s.userId = :userId and s.endedAt is null")
    List<RoomSession> findOpenByUserIdForUpdate(@Param("userId") UUID userId);

    boolean existsByRoomIdAndUserIdAndEndedAtIsNull(UUID roomId, UUID userId);

    /** Is the visit that was open at that moment still open (late commit credit in public rooms)? */
    boolean existsByRoomIdAndUserIdAndEndedAtIsNullAndStartedAtLessThanEqual(UUID roomId, UUID userId, Instant at);

    /**
     * Same, row locked until the transaction ends (commit credit, just before writing the points): an exit that
     * is clearing the person's public-room points finishes first, and the visit then no longer counts.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from RoomSession s where s.roomId = :roomId and s.userId = :userId and s.endedAt is null"
            + " and s.startedAt <= :at")
    List<RoomSession> findOpenVisitStartedByForUpdate(@Param("roomId") UUID roomId, @Param("userId") UUID userId,
                                                      @Param("at") Instant at);

    /** The user's most recent finished visit to the room (its seat is offered again on the next enter). */
    Optional<RoomSession> findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(UUID roomId, UUID userId);

    /** Rooms where the user is inside right now (open sessions). Used to decide where a user's events go. */
    @Query("select s.roomId from RoomSession s where s.userId = :userId and s.endedAt is null")
    List<UUID> findOpenRoomIds(@Param("userId") UUID userId);

    /**
     * The user's visits (any room) that overlap [from, to): started before it ends and ended after it starts
     * (or still open). Used to decide whether a finished focus block earns points.
     */
    @Query("""
            select s from RoomSession s
            where s.userId = :userId and s.startedAt < :to and (s.endedAt is null or s.endedAt > :from)
            order by s.startedAt asc
            """)
    List<RoomSession> findOverlapping(@Param("userId") UUID userId, @Param("from") Instant from,
                                      @Param("to") Instant to);

    /**
     * Everyone with an open session in the room, longest-inside first (public rooms: these are all the
     * people shown). role: OWNER for the room's creator, otherwise MEMBER.
     */
    @Query("""
            select s.userId as userId, u.username as username, u.displayName as displayName,
                   u.workingOn as workingOn,
                   case when r.ownerId = s.userId then com.samedesk.backend.room.RoomRole.OWNER
                        else com.samedesk.backend.room.RoomRole.MEMBER end as role,
                   s.startedAt as startedAt, u.avatar as avatar, s.seat as seat, s.status as status,
                   s.breakSpot as breakSpot, s.breakSlot as breakSlot, s.statusSince as statusSince
            from RoomSession s
            join User u on u.id = s.userId
            join Room r on r.id = s.roomId
            where s.roomId = :roomId and s.endedAt is null
            order by s.startedAt asc
            """)
    List<ActiveSession> findActive(@Param("roomId") UUID roomId);

    /**
     * Every member of a private room, by seat, with their open session if they are inside now
     * (session fields are null when not). lastLeftAt: when their last visit ended (away since).
     */
    @Query("""
            select m.userId as userId, u.username as username, u.displayName as displayName,
                   u.workingOn as workingOn, m.role as role, m.seat as seat, u.avatar as avatar,
                   m.joinedAt as joinedAt, s.startedAt as startedAt, s.status as status, s.breakSpot as breakSpot,
                   s.breakSlot as breakSlot, s.statusSince as statusSince,
                   (select max(x.endedAt) from RoomSession x where x.roomId = m.roomId and x.userId = m.userId) as lastLeftAt
            from RoomMember m
            join User u on u.id = m.userId
            left join RoomSession s on s.roomId = m.roomId and s.userId = m.userId and s.endedAt is null
            where m.roomId = :roomId
            order by m.seat asc
            """)
    List<MemberPresence> findMemberPresence(@Param("roomId") UUID roomId);

    /** People inside the room now. */
    long countByRoomIdAndEndedAtIsNull(UUID roomId);

    /** People inside now, per public room that has anyone (the lobby's periodic counts). */
    @Query("""
            select s.roomId as roomId, count(s) as total from RoomSession s
            join Room r on r.id = s.roomId
            where s.endedAt is null and r.visibility = com.samedesk.backend.room.RoomVisibility.PUBLIC
            group by s.roomId
            """)
    List<RoomMemberRepository.RoomCount> countInsidePublicRooms();

    /** People inside now for many rooms in one query. */
    @Query("""
            select s.roomId as roomId, count(s) as total from RoomSession s
            where s.roomId in :roomIds and s.endedAt is null group by s.roomId
            """)
    List<RoomMemberRepository.RoomCount> countInsideByRoomIds(@Param("roomIds") java.util.Collection<UUID> roomIds);

    /** Desk seats held by the people inside the room now (open sessions only). */
    @Query("select s.seat from RoomSession s where s.roomId = :roomId and s.endedAt is null and s.seat is not null")
    List<Integer> findSeatsTaken(@Param("roomId") UUID roomId);

    /** Places of this break spot that other people in the room hold now (open sessions only). */
    @Query("""
            select s.breakSlot from RoomSession s
            where s.roomId = :roomId and s.endedAt is null and s.userId <> :userId and s.breakSpot = :spot
            """)
    List<Integer> findSlotsTakenByOthers(@Param("roomId") UUID roomId, @Param("userId") UUID userId,
                                         @Param("spot") String spot);

    /**
     * Open sessions whose last heartbeat is older than the cutoff, rows locked until the transaction ends. The
     * sweeper closes them one by one through {@link RoomSession#timeOut}, so focus fields are cleared and the
     * last stretch of focus is counted, the same as when a stale session is found by its owner's next request.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from RoomSession s where s.endedAt is null and s.lastSeenAt < :cutoff order by s.lastSeenAt asc")
    List<RoomSession> findStaleForUpdate(@Param("cutoff") Instant cutoff);

    interface ActiveSession {
        UUID getUserId();

        String getUsername();

        /** Name shown instead of the user name (V29), or null. */
        String getDisplayName();

        /** The person's "what I am working on" line (V29), or null. */
        String getWorkingOn();

        RoomRole getRole();

        Instant getStartedAt();

        /** Stored avatar JSON, or null. */
        String getAvatar();

        /** Desk seat (0-based); null only for sessions older than V9. */
        Integer getSeat();

        PresenceStatus getStatus();

        /** Break spot id while on BREAK, otherwise null. */
        String getBreakSpot();

        /** Place of the break spot (0-based) while on BREAK, otherwise null. */
        Integer getBreakSlot();

        Instant getStatusSince();
    }

    /** A private room's member and, if inside now, their open session (otherwise those fields are null). */
    interface MemberPresence {
        UUID getUserId();

        String getUsername();

        /** Name shown instead of the user name (V29), or null. */
        String getDisplayName();

        /** The person's "what I am working on" line (V29), or null. */
        String getWorkingOn();

        RoomRole getRole();

        Integer getSeat();

        String getAvatar();

        Instant getJoinedAt();

        Instant getStartedAt();

        PresenceStatus getStatus();

        String getBreakSpot();

        Integer getBreakSlot();

        Instant getStatusSince();

        Instant getLastLeftAt();
    }
}
