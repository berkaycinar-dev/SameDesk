package com.samedesk.backend.mail;

/**
 * One plain-text e-mail to one address. The text may hold a one-time link: never log it outside
 * {@link LogMailSender} (local development only).
 */
public record MailMessage(String to, String subject, String text) {

    @Override
    public String toString() {
        return "MailMessage[to=" + MailProperties.mask(to) + ", subject=" + subject + "]";
    }
}
