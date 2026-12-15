package com.samedesk.backend.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Local development and tests: nothing is sent, the whole mail (with its link) goes into the log, so a developer can
 * open the link by hand. Refused in the prod profile (MailConfig): one-time links in server logs would let anyone who
 * reads the logs reset a password.
 */
public class LogMailSender implements MailSender {

    private static final Logger log = LoggerFactory.getLogger(LogMailSender.class);

    @Override
    public void send(MailMessage message) {
        log.info("mail (log only, not sent) to={} subject=\"{}\"\n{}", message.to(), message.subject(), message.text());
    }
}
