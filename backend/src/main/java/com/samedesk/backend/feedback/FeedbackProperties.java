package com.samedesk.backend.feedback;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Settings under {@code app.feedback}: messages per person per hour (0 or less = no limit). */
@ConfigurationProperties(prefix = "app.feedback")
public record FeedbackProperties(@DefaultValue("5") int perHour) {
}
