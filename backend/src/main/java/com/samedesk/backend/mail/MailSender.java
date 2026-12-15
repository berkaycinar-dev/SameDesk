package com.samedesk.backend.mail;

/**
 * Sends e-mail. Behind an interface so the provider can change and tests never send real mail:
 * {@link ResendMailSender} on a server ({@code MAIL_PROVIDER=resend}), {@link LogMailSender} locally
 * ({@code MAIL_PROVIDER=log}, writes the mail into the log). Callers use {@link Mailer}, not this directly.
 */
public interface MailSender {

    /** Sends the message now (blocking). Throws {@link MailSendException} when the provider refuses it or cannot be reached. */
    void send(MailMessage message);

    /** The provider refused the mail or could not be reached. The message never contains the mail's text. */
    class MailSendException extends RuntimeException {
        public MailSendException(String message) {
            super(message);
        }
    }
}
