package com.samedesk.backend.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Against a local HTTP server standing in for Resend: no real mail, no network. */
class ResendMailSenderTest {

    private HttpServer server;
    private final AtomicReference<String> body = new AtomicReference<>();
    private final AtomicReference<String> auth = new AtomicReference<>();
    private volatile int status = 200;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/emails", exchange -> {
            auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] answer = "{\"id\":\"x\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, answer.length);
            exchange.getResponseBody().write(answer);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private ResendMailSender sender() {
        return new ResendMailSender("http://127.0.0.1:" + server.getAddress().getPort(), "re_test_key",
                "SameDesk <noreply@example.com>");
    }

    @Test
    void postsTheMailAsJsonWithTheApiKey() {
        sender().send(new MailMessage("ada@example.com", "Şifre sıfırlama", "Bağlantı: https://x#token=1"));

        assertThat(auth.get()).isEqualTo("Bearer re_test_key");
        assertThat(body.get()).contains("\"from\":\"SameDesk <noreply@example.com>\"")
                .contains("\"to\":[\"ada@example.com\"]")
                .contains("\"subject\":\"Şifre sıfırlama\"")
                .contains("\"text\":\"Bağlantı: https://x#token=1\"");
    }

    @Test
    void aRefusedMailIsAnErrorThatOnlyNamesTheStatus() {
        status = 422;

        assertThatThrownBy(() -> sender().send(new MailMessage("ada@example.com", "s", "secret-link")))
                .isInstanceOf(MailSender.MailSendException.class)
                .hasMessageContaining("422")
                .hasMessageNotContaining("secret-link")
                .hasMessageNotContaining("re_test_key");
    }
}
