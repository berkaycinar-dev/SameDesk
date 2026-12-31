package com.samedesk.backend.admin;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The action log (admin_audit). Rows hold ids only, no names or addresses, and cannot be changed or deleted (database
 * trigger). Write inside the transaction of the action, so neither exists without the other.
 */
@Component
class AdminAudit {

    enum Action {
        PAIRED, OPENED, BACKUP_CODE_USED, LOCKED, EMAIL_SEEN, NAME_CLEARED, WORKING_ON_CLEARED, SUSPENDED, REOPENED,
        REPORT_CLOSED
    }

    private final JdbcTemplate jdbc;

    AdminAudit(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    void write(UUID actorId, Action action, UUID targetId, String detail) {
        jdbc.update("insert into admin_audit (actor_id, action, target_id, detail) values (?, ?, ?, ?)",
                actorId, action.name(), targetId, detail);
    }
}
