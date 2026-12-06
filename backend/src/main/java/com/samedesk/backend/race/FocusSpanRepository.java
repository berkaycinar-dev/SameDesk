package com.samedesk.backend.race;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface FocusSpanRepository extends JpaRepository<FocusSpan, UUID> {

    /**
     * Extends the person's span in the room that ends exactly where this counted stretch starts (focus time is
     * counted in back-to-back stretches). Returns 0 when there is none: the focus started anew.
     */
    @Modifying
    @Query(nativeQuery = true, value = """
            UPDATE focus_spans SET ended_at = :to
            WHERE room_id = :roomId AND user_id = :userId AND ended_at = :from
            """)
    int extend(@Param("roomId") UUID roomId, @Param("userId") UUID userId, @Param("from") Instant from,
               @Param("to") Instant to);

    /** A new span (the focus started, or resumed after a pause). */
    @Modifying
    @Query(nativeQuery = true, value = """
            INSERT INTO focus_spans (room_id, user_id, started_at, ended_at) VALUES (:roomId, :userId, :from, :to)
            """)
    int start(@Param("roomId") UUID roomId, @Param("userId") UUID userId, @Param("from") Instant from,
              @Param("to") Instant to);

    /** The person's spans that end at or after the moment and start at or before the other (overlap test). */
    @Query("""
            select s from FocusSpan s
            where s.userId = :userId and s.endedAt >= :from and s.startedAt <= :to
            """)
    List<FocusSpan> findOverlapping(@Param("userId") UUID userId, @Param("from") Instant from,
                                    @Param("to") Instant to);

    /** People who focused in a commit-bonus room at or after the moment (whose GitHub activity to read). */
    @Query("select distinct s.userId from FocusSpan s where s.endedAt >= :since")
    List<UUID> findUsersFocusedSince(@Param("since") Instant since);

    @Modifying
    @Query("delete from FocusSpan s where s.endedAt < :before")
    int deleteEndedBefore(@Param("before") Instant before);
}
