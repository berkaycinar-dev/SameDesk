package com.samedesk.backend.account;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.account} in application.yml.
 *
 * @param resetTtlMinutes      a password reset link works this long
 * @param verifyTtlHours       an e-mail verification or e-mail change link works this long
 * @param mailsPerEmailPerHour at most this many link mails go to one address per hour; more requests get the same
 *                             answer but no mail (nobody can flood someone's inbox through us). 0 or less = no limit
 */
@ConfigurationProperties(prefix = "app.account")
public record AccountProperties(
        @DefaultValue("30") long resetTtlMinutes,
        @DefaultValue("24") long verifyTtlHours,
        @DefaultValue("3") int mailsPerEmailPerHour) {
}
