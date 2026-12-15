package com.samedesk.backend.mail;

import com.samedesk.backend.common.error.ServiceUnavailableException;
import com.samedesk.backend.realtime.AfterCommit;
import jakarta.annotation.PreDestroy;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * What the account features use to send e-mail. Mails go out after the database transaction commits (no mail for a
 * change that was rolled back) and on a background thread: the request does not wait for the provider, so answering
 * takes the same time whether a mail was sent or not (password reset must not reveal which e-mails are registered).
 * A failed send is logged and dropped; the user asks again (there is no outbox table). Mails still queued when the
 * server stops get a few seconds to go out.
 */
public class Mailer {

    public static final String DISABLED = "MAIL_DISABLED";
    private static final Logger log = LoggerFactory.getLogger(Mailer.class);
    private static final int QUEUE = 200;

    private final MailSender sender;
    private final boolean enabled;
    private final String appUrl;
    private final ExecutorService executor;

    public Mailer(MailSender sender, boolean enabled, String appUrl) {
        this.sender = sender;
        this.enabled = enabled;
        this.appUrl = appUrl == null ? "" : appUrl.replaceAll("/+$", "");
        this.executor = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(QUEUE),
                r -> {
                    Thread t = new Thread(r, "mail-sender");
                    t.setDaemon(true);
                    return t;
                });
    }

    /** False when e-mail is off on this server ({@code MAIL_PROVIDER=none}). */
    public boolean enabled() {
        return enabled;
    }

    /** 503 MAIL_DISABLED when e-mail is off: for features that cannot work without sending a mail. */
    public void requireEnabled() {
        if (!enabled) {
            throw new ServiceUnavailableException(DISABLED, "E-mail is not set up on this server.");
        }
    }

    /**
     * A link to a frontend page carrying a one-time token. The token goes into the fragment ({@code #token=}): browsers
     * never send the fragment to a server or in the Referer header, so it does not end up in access logs.
     */
    public String link(String path, String token) {
        return page(path) + "#token=" + token;
    }

    /** A frontend page without a token, e.g. the "forgot password" page. */
    public String page(String path) {
        return appUrl + path;
    }

    /** Queues the mail to go out after the current transaction commits (at once without one). Does nothing when off. */
    public void sendAfterCommit(MailMessage message) {
        if (!enabled) {
            return;
        }
        AfterCommit.run(() -> {
            try {
                executor.execute(() -> deliver(message));
            } catch (RejectedExecutionException e) {
                log.error("mail queue full, mail dropped: {}", message);
            }
        });
    }

    private void deliver(MailMessage message) {
        try {
            sender.send(message);
            log.info("mail sent: {}", message);
        } catch (RuntimeException e) {
            log.error("mail not sent: {} ({})", message, e.getMessage());
        }
    }

    @PreDestroy
    void stop() throws InterruptedException {
        executor.shutdown();
        if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
            executor.shutdownNow();
        }
    }
}
