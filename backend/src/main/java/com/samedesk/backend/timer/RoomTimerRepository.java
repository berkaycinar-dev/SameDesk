package com.samedesk.backend.timer;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomTimerRepository extends JpaRepository<RoomTimer, UUID> {

    /** Locks the room's timer row so two commands for one room are handled one after the other. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from RoomTimer t where t.roomId = :roomId")
    Optional<RoomTimer> findByRoomIdForUpdate(@Param("roomId") UUID roomId);

    /** Creates the room's idle timer if it does not exist yet. Safe when two requests race. */
    @Modifying
    @Query(value = """
            insert into room_timers (room_id, mode, preset, phase, status, remaining_seconds, elapsed_seconds,
                                     version, completed_focus_blocks)
            values (:roomId, 'POMODORO', :preset, 'FOCUS', 'IDLE', :remainingSeconds, 0, 0, 0)
            on conflict (room_id) do nothing
            """, nativeQuery = true)
    void insertIfAbsent(@Param("roomId") UUID roomId, @Param("preset") String preset,
                        @Param("remainingSeconds") int remainingSeconds);
}
