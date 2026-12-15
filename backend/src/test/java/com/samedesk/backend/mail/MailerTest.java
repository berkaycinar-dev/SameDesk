package com.samedesk.backend.mail;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class MailerTest {

    @Test
    void linksCarryTheTokenInTheFragment() {
        Mailer mailer = new Mailer(m -> { }, true, "https://samedesk.example/");

        assertThat(mailer.link("/sifre-sifirla", "abc")).isEqualTo("https://samedesk.example/sifre-sifirla#token=abc");
    }

    @Test
    void sendsInTheBackgroundAndSurvivesAFailingProvider() throws Exception {
        BlockingQueue<MailMessage> sent = new ArrayBlockingQueue<>(2);
        Mailer mailer = new Mailer(m -> {
            if (m.subject().equals("fail")) {
                throw new MailSender.MailSendException("refused");
            }
            sent.add(m);
        }, true, "http://localhost");

        mailer.sendAfterCommit(new MailMessage("ada@example.com", "fail", "x"));
        mailer.sendAfterCommit(new MailMessage("ada@example.com", "hello", "x"));

        assertThat(sent.poll(5, TimeUnit.SECONDS)).extracting(MailMessage::subject).isEqualTo("hello");
        mailer.stop();
    }

    @Test
    void sendsNothingWhenOff() throws Exception {
        BlockingQueue<MailMessage> sent = new ArrayBlockingQueue<>(1);
        Mailer mailer = new Mailer(sent::add, false, "");

        mailer.sendAfterCommit(new MailMessage("ada@example.com", "hello", "x"));

        assertThat(sent.poll(200, TimeUnit.MILLISECONDS)).isNull();
        mailer.stop();
    }

    @Test
    void theMessageNeverPrintsItsText() {
        assertThat(new MailMessage("ada@example.com", "Şifre", "secret-link").toString())
                .doesNotContain("secret-link").doesNotContain("ada@").contains("a***@example.com");
    }
}
