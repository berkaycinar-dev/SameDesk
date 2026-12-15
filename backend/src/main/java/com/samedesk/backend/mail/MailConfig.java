package com.samedesk.backend.mail;

import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

/**
 * Picks the mail provider from {@code MAIL_PROVIDER} and checks its settings at startup.
 * <ul>
 *   <li>{@code resend}: needs {@code RESEND_API_KEY}, {@code MAIL_FROM} and {@code APP_URL}; missing ones stop the
 *       app (a server that says it sends mail must really be able to).</li>
 *   <li>{@code log}: local default. Refused in the prod profile (one-time links would land in server logs).</li>
 *   <li>{@code none}: e-mail off, the prod default. Features that must send a mail answer 503 MAIL_DISABLED;
 *       e-mail verification is not required then (nobody could verify).</li>
 * </ul>
 */
@Configuration
@EnableConfigurationProperties(MailProperties.class)
public class MailConfig {

    private static final Logger log = LoggerFactory.getLogger(MailConfig.class);

    @Bean
    Mailer mailer(MailProperties props, Environment env) {
        return create(props, env.matchesProfiles("prod"));
    }

    static Mailer create(MailProperties props, boolean prod) {
        String provider = props.provider() == null ? "" : props.provider().trim().toLowerCase(Locale.ROOT);
        switch (provider) {
            case MailProperties.RESEND -> {
                require(props.resendApiKey(), "RESEND_API_KEY");
                require(props.from(), "MAIL_FROM");
                require(props.appUrl(), "APP_URL");
                log.info("mail provider resend from={}", props.from());
                return new Mailer(new ResendMailSender(props.resendUrl(), props.resendApiKey().trim(), props.from().trim()),
                        true, props.appUrl().trim());
            }
            case MailProperties.LOG -> {
                if (prod) {
                    throw new IllegalStateException("MAIL_PROVIDER=log writes one-time links into the log and is not "
                            + "allowed in prod; use resend or none");
                }
                require(props.appUrl(), "APP_URL");
                log.info("mail provider log: mails are written into the log, not sent");
                return new Mailer(new LogMailSender(), true, props.appUrl().trim());
            }
            case MailProperties.NONE, "" -> {
                log.warn("mail is off (MAIL_PROVIDER=none): password reset, e-mail verification and e-mail change "
                        + "answer 503 MAIL_DISABLED");
                return new Mailer(message -> {
                    throw new MailSender.MailSendException("mail is off");
                }, false, props.appUrl());
            }
            default -> throw new IllegalStateException("MAIL_PROVIDER must be resend, log or none, not " + provider);
        }
    }

    private static void require(String value, String name) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(name + " is required for the chosen MAIL_PROVIDER");
        }
    }
}
