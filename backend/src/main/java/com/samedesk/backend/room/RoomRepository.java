package com.samedesk.backend.room;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomRepository extends JpaRepository<Room, UUID> {

    Page<Room> findByVisibility(RoomVisibility visibility, Pageable pageable);

    /**
     * Public rooms for the search form (Y5). {@code pattern} is a LIKE pattern on the lower-cased name (see
     * {@link RoomQuery#namePattern()}); {@code availableOnly} keeps rooms with fewer people inside than seats;
     * {@code raceMode} is 0 either, 1 race rooms, 2 rooms without a race; {@code theme} is a theme name or "" for all. Newest first.
     */
    @Query(value = """
            select r from Room r
            where r.visibility = com.samedesk.backend.room.RoomVisibility.PUBLIC
              and lower(r.name) like :pattern escape '\\'
              and (:theme = '' or r.theme = :theme)
              and (:raceMode = 0 or (:raceMode = 1 and r.raceEnabled = true) or (:raceMode = 2 and r.raceEnabled = false))
              and (:availableOnly = false or
                   (select count(s) from RoomSession s where s.roomId = r.id and s.endedAt is null) < r.maxMembers)
            order by r.createdAt desc, r.id desc
            """,
            countQuery = """
            select count(r) from Room r
            where r.visibility = com.samedesk.backend.room.RoomVisibility.PUBLIC
              and lower(r.name) like :pattern escape '\\'
              and (:theme = '' or r.theme = :theme)
              and (:raceMode = 0 or (:raceMode = 1 and r.raceEnabled = true) or (:raceMode = 2 and r.raceEnabled = false))
              and (:availableOnly = false or
                   (select count(s) from RoomSession s where s.roomId = r.id and s.endedAt is null) < r.maxMembers)
            """)
    Page<Room> searchPublicNewest(@Param("pattern") String pattern, @Param("raceMode") int raceMode,
                                  @Param("availableOnly") boolean availableOnly,
                                  @Param("theme") String theme, Pageable pageable);

    /** Same filters, the rooms with the most people inside first, then newest. */
    @Query(value = """
            select r from Room r
            where r.visibility = com.samedesk.backend.room.RoomVisibility.PUBLIC
              and lower(r.name) like :pattern escape '\\'
              and (:theme = '' or r.theme = :theme)
              and (:raceMode = 0 or (:raceMode = 1 and r.raceEnabled = true) or (:raceMode = 2 and r.raceEnabled = false))
              and (:availableOnly = false or
                   (select count(s) from RoomSession s where s.roomId = r.id and s.endedAt is null) < r.maxMembers)
            order by (select count(s2) from RoomSession s2 where s2.roomId = r.id and s2.endedAt is null) desc,
                     r.createdAt desc, r.id desc
            """,
            countQuery = """
            select count(r) from Room r
            where r.visibility = com.samedesk.backend.room.RoomVisibility.PUBLIC
              and lower(r.name) like :pattern escape '\\'
              and (:theme = '' or r.theme = :theme)
              and (:raceMode = 0 or (:raceMode = 1 and r.raceEnabled = true) or (:raceMode = 2 and r.raceEnabled = false))
              and (:availableOnly = false or
                   (select count(s) from RoomSession s where s.roomId = r.id and s.endedAt is null) < r.maxMembers)
            """)
    Page<Room> searchPublicPopular(@Param("pattern") String pattern, @Param("raceMode") int raceMode,
                                   @Param("availableOnly") boolean availableOnly,
                                  @Param("theme") String theme, Pageable pageable);

    boolean existsByInviteCode(String inviteCode);

    Optional<Room> findByInviteCode(String inviteCode);

    /**
     * Share-locks the room row: its owner cannot change until the transaction ends (the transfer takes the update
     * lock), while rows that only reference the room can still be inserted.
     */
    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select r from Room r where r.id = :id")
    Optional<Room> findByIdForShare(@Param("id") UUID id);

    /** The live rooms the user owns (account deletion deletes them). */
    @Query("select r.id from Room r where r.ownerId = :ownerId")
    List<UUID> findIdsByOwnerId(@Param("ownerId") UUID ownerId);

    /** How many rooms the user owns (the limit counts these). */
    long countByOwnerId(UUID ownerId);

    /** "My rooms": the rooms the user owns and the private rooms they are a member of, newest first. */
    @Query("""
            select r from Room r
            where r.ownerId = :userId or r.id in (select m.roomId from RoomMember m where m.userId = :userId)
            order by r.createdAt desc
            """)
    List<Room> findMine(@Param("userId") UUID userId);

    /** Locks the room row so two people cannot take the last seat at the same time. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Room r where r.id = :id")
    Optional<Room> findByIdForUpdate(@Param("id") UUID id);
}
