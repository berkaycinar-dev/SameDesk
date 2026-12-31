package com.samedesk.backend.admin;

import com.samedesk.backend.common.config.Secrets;
import java.time.LocalDate;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings of the admin panel ({@code app.admin}, backend/ADMIN_PANEL.md).
 *
 * @param key             ADMIN_PANEL_KEY, at least 32 bytes; without it the panel does not exist (404)
 * @param launchDay       first day of the "since the launch" period
 * @param idleMinutes     a panel session without a request for this long is over
 * @param maxSessionHours a panel session is over after this long even when it is used
 * @param maxFailedCodes  wrong codes in a row before the lock
 * @param lockMinutes     length of the first lock; each following one doubles, up to a day
 */
@ConfigurationProperties("app.admin")
public record AdminProperties(@DefaultValue("") String key, @DefaultValue("2026-12-28") LocalDate launchDay,
                              @DefaultValue("30") int idleMinutes, @DefaultValue("12") int maxSessionHours,
                              @DefaultValue("5") int maxFailedCodes, @DefaultValue("15") int lockMinutes) {

    @Override
    public String toString() {
        return "AdminProperties[key=" + Secrets.redact(key) + ", launchDay=" + launchDay + "]";
    }
}
