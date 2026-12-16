package com.samedesk.backend.room;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Room bans (V34). */
public interface RoomBanRepository extends JpaRepository<RoomBan, RoomBan.Key> {

    boolean existsByRoomIdAndUserId(UUID roomId, UUID userId);

    /** Lifts the ban; 0 when there was none. */
    @Modifying
    @Query("delete from RoomBan b where b.roomId = :roomId and b.userId = :userId")
    int deleteByRoomIdAndUserId(@Param("roomId") UUID roomId, @Param("userId") UUID userId);

    /** The room's bans with the names to show, newest first. */
    @Query("""
            select b.userId as userId, u.username as username, u.displayName as displayName, b.bannedAt as bannedAt
            from RoomBan b join User u on u.id = b.userId
            where b.roomId = :roomId
            order by b.bannedAt desc
            """)
    List<BannedUser> findBanned(@Param("roomId") UUID roomId);

    interface BannedUser {
        UUID getUserId();

        String getUsername();

        String getDisplayName();

        Instant getBannedAt();
    }
}
