package com.samedesk.backend.moderation;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Settings under {@code app.moderation}: reports one person may send per day (0 or less = no limit). */
@ConfigurationProperties(prefix = "app.moderation")
public record ModerationProperties(@DefaultValue("10") int reportsPerDay) {
}
