package com.samedesk.backend.auth;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Writes where a new account came from (V39), in the transaction that opens it. */
@Component
public class SignupSources {

    private final JdbcTemplate jdbc;

    public SignupSources(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** source null: a client that does not send it; no row, so the account's source reads as unknown. */
    public void store(UUID userId, SignupSource source) {
        if (source == null) {
            return;
        }
        jdbc.update("""
                insert into signup_sources (user_id, utm_source, utm_medium, utm_campaign, referrer_host)
                values (?, ?, ?, ?, ?)""",
                userId, source.utmSource(), source.utmMedium(), source.utmCampaign(), source.referrer());
    }
}
