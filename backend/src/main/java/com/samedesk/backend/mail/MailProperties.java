package com.samedesk.backend.mail;

import com.samedesk.backend.common.config.Secrets;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.mail} in application.yml.
 *
 * @param provider     {@code resend} (sends through Resend), {@code log} (local: writes mails into the log, refused in
 *                     prod) or {@code none} (e-mail off: password reset, e-mail verification and e-mail change answer
 *                     503 MAIL_DISABLED, and verification is not required)
 * @param resendApiKey Resend API key ({@code RESEND_API_KEY}); required with {@code resend}. Secret
 * @param from         sender, e.g. {@code SameDesk <noreply@example.com>} ({@code MAIL_FROM}); the domain must be
 *                     verified at the provider. Required with {@code resend}
 * @param appUrl       the frontend's address ({@code APP_URL}); links in mails point here. Required when mail is on
 * @param resendUrl    Resend's API address (tests point it at a local server)
 */
@ConfigurationProperties(prefix = "app.mail")
public record MailProperties(
        @DefaultValue("log") String provider,
        @DefaultValue("") String resendApiKey,
        @DefaultValue("") String from,
        @DefaultValue("") String appUrl,
        @DefaultValue("https://api.resend.com") String resendUrl) {

    public static final String RESEND = "resend";
    public static final String LOG = "log";
    public static final String NONE = "none";

    /** The API key is never printed (see {@link Secrets}). */
    @Override
    public String toString() {
        return "MailProperties[provider=" + provider + ", resendApiKey=" + Secrets.redact(resendApiKey) + ", from="
                + from + ", appUrl=" + appUrl + ", resendUrl=" + resendUrl + "]";
    }

    /** "ada@example.com" -> "a***@example.com", for logs. */
    static String mask(String email) {
        if (email == null) {
            return null;
        }
        int at = email.indexOf('@');
        return at <= 0 ? "***" : email.charAt(0) + "***" + email.substring(at);
    }
}
