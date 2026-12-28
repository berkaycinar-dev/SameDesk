package com.samedesk.backend.moderation;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Blocking people (V37). The blocker no longer reads the blocked person's free text (display name, working-on line;
 * the services that list people ask {@link #blockedBy}) and neither can open the other's profile
 * ({@link #eitherBlocked}). Nobody leaves a room and seats and counts stay as they are. The blocked person is not
 * told: their profile request looks like a profile that is not shared. Snapshots on the room's STOMP channel go to
 * everyone in the room alike, so there the client leaves the text out.
 */
@Service
public class UserBlockService {

    static final String USER_NOT_FOUND = "USER_NOT_FOUND";

    private final JdbcTemplate jdbc;
    private final Clock clock;

    public UserBlockService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** Blocking again changes nothing. 409 CANNOT_BLOCK_SELF, 404 USER_NOT_FOUND. */
    @Transactional
    public void block(UUID blockerId, UUID blockedId) {
        if (blockerId.equals(blockedId)) {
            throw new BusinessRuleException("CANNOT_BLOCK_SELF", "You cannot block yourself.");
        }
        requireUser(jdbc, blockedId);
        jdbc.update("""
                insert into user_blocks (blocker_id, blocked_id, created_at) values (?, ?, ?)
                on conflict (blocker_id, blocked_id) do nothing""",
                blockerId, blockedId, Timestamp.from(clock.instant()));
    }

    /** Lifting a block that does not exist changes nothing. */
    @Transactional
    public void unblock(UUID blockerId, UUID blockedId) {
        jdbc.update("delete from user_blocks where blocker_id = ? and blocked_id = ?", blockerId, blockedId);
    }

    /** The people this person blocked, newest first. */
    @Transactional(readOnly = true)
    public List<BlockedUserResponse> list(UUID blockerId) {
        return jdbc.query("""
                select b.blocked_id, u.username, b.created_at from user_blocks b
                join users u on u.id = b.blocked_id and u.deleted_at is null
                where b.blocker_id = ? order by b.created_at desc, b.blocked_id""",
                (rs, n) -> new BlockedUserResponse(rs.getObject(1, UUID.class), rs.getString(2),
                        rs.getTimestamp(3).toInstant()), blockerId);
    }

    /** Ids of the people this person blocked: their free text is left out of what this person reads. */
    @Transactional(readOnly = true)
    public Set<UUID> blockedBy(UUID blockerId) {
        return new HashSet<>(jdbc.queryForList("select blocked_id from user_blocks where blocker_id = ?", UUID.class,
                blockerId));
    }

    /** Whether one of the two blocked the other, whichever way round. */
    @Transactional(readOnly = true)
    public boolean eitherBlocked(UUID a, UUID b) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists (select 1 from user_blocks
                               where (blocker_id = ? and blocked_id = ?) or (blocker_id = ? and blocked_id = ?))""",
                Boolean.class, a, b, b, a));
    }

    static void requireUser(JdbcTemplate jdbc, UUID userId) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject(
                "select exists (select 1 from users where id = ? and deleted_at is null)", Boolean.class, userId))) {
            throw new NotFoundException(USER_NOT_FOUND, "No such user.");
        }
    }
}
