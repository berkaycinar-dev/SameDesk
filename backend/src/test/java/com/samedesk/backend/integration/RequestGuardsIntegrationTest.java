package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * The guards in front of the controllers on a real Tomcat: another spelling of a path ("%6C" for "l") or HEAD instead
 * of GET must not slip past the metrics token or the per-IP limits, and a request body has a size limit.
 */
@EnabledIfDockerAvailable
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.github.events.enabled=false",
        "app.room-sessions.sweep-interval-ms=3600000",
        "app.account.require-verified-email=false",
        "app.metrics.token=integration-metrics-token-0123456789",
        "app.rate-limit.enabled=true",
        "app.rate-limit.limits[/api/v1/auth/password/reset]=2",
        "app.rate-limit.read-limits[/api/v1/rooms/invite/*]=2",
        "app.http.max-body-bytes=20000"
})
class RequestGuardsIntegrationTest extends PostgresIntegrationTest {

    private static final String RESET = "{\"token\":\"no-such-token\",\"newPassword\":\"brand-new-pass-1\"}";

    private final HttpClient client = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    int port;

    @Test
    void theMetricsTokenIsNeededForEverySpellingOfThePath() throws Exception {
        assertThat(send(request("/actuator/prometheus")).statusCode()).isEqualTo(401);
        assertThat(send(request("/actuator/%70rometheus")).statusCode()).isEqualTo(401);
        assertThat(send(request("/%61ctuator/prometheus")).statusCode()).isEqualTo(401);
        assertThat(send(request("/actuator/%70rometheus")
                .header("Authorization", "Bearer integration-metrics-token-0123456789")).statusCode()).isEqualTo(200);
    }

    @Test
    void everySpellingOfALimitedPathCountsTogether() throws Exception {
        assertThat(send(json("/api/v1/auth/password/reset", RESET)).statusCode()).isEqualTo(409);
        assertThat(send(json("/api/v1/auth/password/%72eset", RESET)).statusCode()).isEqualTo(409);

        HttpResponse<String> third = send(json("/api/v1/auth/password/r%65set", RESET));
        assertThat(third.statusCode()).isEqualTo(429);
        assertThat(third.body()).contains("RATE_LIMITED");
        assertThat(send(json("/api/v1/auth/password/reset", RESET)).statusCode()).isEqualTo(429);
    }

    @Test
    void headCountsLikeGetSoInviteCodesCannotBeGuessedWithIt() throws Exception {
        String token = register();
        for (int i = 0; i < 2; i++) {
            assertThat(send(head("/api/v1/rooms/invite/ZZZZZZZ" + (2 + i), token)).statusCode()).isEqualTo(404);
        }
        assertThat(send(head("/api/v1/rooms/invite/ZZZZZZZ9", token)).statusCode()).isEqualTo(429);
        assertThat(send(request("/api/v1/rooms/invite/ZZZZZZZ9")).statusCode()).isEqualTo(429);
    }

    @Test
    void aBodyOverTheLimitIsRefusedWithAndWithoutALengthHeader() throws Exception {
        String big = "{\"email\":\"" + "a".repeat(30_000) + "\",\"password\":\"x\"}";

        HttpResponse<String> sized = send(json("/api/v1/auth/login", big));
        assertThat(sized.statusCode()).isEqualTo(413);
        assertThat(sized.body()).contains("PAYLOAD_TOO_LARGE");

        // A stream has no Content-Length: the body is sent in chunks and counted while it is read.
        HttpResponse<String> chunked = send(request("/api/v1/auth/login").header("Content-Type", "application/json")
                .POST(BodyPublishers.ofInputStream(
                        () -> new ByteArrayInputStream(big.getBytes(StandardCharsets.UTF_8)))));
        assertThat(chunked.statusCode()).isEqualTo(413);
        assertThat(chunked.body()).contains("PAYLOAD_TOO_LARGE");
    }

    @Test
    void theWebhookKeepsItsOwnLargerLimit() throws Exception {
        String push = "{\"x\":\"" + "a".repeat(30_000) + "\"}";
        assertThat(send(json("/api/v1/integrations/github/webhook", push)).statusCode()).isIn(401, 403);
    }

    private HttpRequest.Builder request(String rawPath) {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + rawPath));
    }

    private HttpRequest.Builder json(String rawPath, String body) {
        return request(rawPath).header("Content-Type", "application/json").POST(BodyPublishers.ofString(body));
    }

    private HttpRequest.Builder head(String rawPath, String token) {
        return request(rawPath).header("Authorization", "Bearer " + token)
                .method("HEAD", BodyPublishers.noBody());
    }

    private HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String register() throws Exception {
        String name = "g" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        HttpResponse<String> res = send(json("/api/v1/auth/register", "{\"email\":\"" + name
                + "@example.test\",\"username\":\"" + name + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}"));
        assertThat(res.statusCode()).as(res.body()).isEqualTo(201);
        Matcher m = Pattern.compile("\"accessToken\":\"([^\"]*)\"").matcher(res.body());
        assertThat(m.find()).isTrue();
        return m.group(1);
    }
}
