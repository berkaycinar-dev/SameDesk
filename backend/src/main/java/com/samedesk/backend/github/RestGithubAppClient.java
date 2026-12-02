package com.samedesk.backend.github;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link GithubAppClient} over HTTPS: an App JWT buys an installation token (kept in memory until shortly
 * before it expires), the token reads GET /repos/{owner}/{repo}/commits/{sha}. The JWT alone reads
 * GET /users/{login}/installation (is the App installed on that account). Tokens are never stored or logged.
 * A key that is set but cannot be read stops the application at startup, so a typo does not go unnoticed.
 */
@Component
public class RestGithubAppClient implements GithubAppClient {

    private static final Logger log = LoggerFactory.getLogger(RestGithubAppClient.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern REPOSITORY = Pattern.compile("[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}");
    private static final Pattern SHA = Pattern.compile("[0-9a-f]{40}");
    private static final Pattern LOGIN = Pattern.compile("[A-Za-z0-9][A-Za-z0-9-]{0,38}");
    private static final String API = "https://api.github.com";

    private record Token(String value, Instant expiresAt) {
    }

    private final GithubAppJwt jwt;
    private final RestClient http;
    private final Clock clock;
    private final Map<Long, Token> tokens = new ConcurrentHashMap<>();

    public RestGithubAppClient(GithubProperties properties, Clock clock) {
        this.clock = clock;
        if (properties.appConfigured()) {
            try {
                this.jwt = new GithubAppJwt(properties.appId(), properties.privateKey());
            } catch (IllegalArgumentException e) {
                throw new IllegalStateException("app.github.private-key is set but is not a valid RSA key: "
                        + e.getMessage(), e);
            }
        } else {
            this.jwt = null;
        }
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(3));
        factory.setReadTimeout(Duration.ofSeconds(5));
        this.http = RestClient.builder()
                .requestFactory(factory)
                .baseUrl(API)
                .defaultHeader("User-Agent", "samedesk-backend")
                .defaultHeader("Accept", "application/vnd.github+json")
                .defaultHeader("X-GitHub-Api-Version", "2022-11-28")
                .build();
    }

    @Override
    public boolean configured() {
        return jwt != null;
    }

    @Override
    public Optional<CommitDetails> commit(long installationId, String repository, String sha) {
        if (jwt == null || installationId <= 0 || repository == null || !REPOSITORY.matcher(repository).matches()
                || sha == null || !SHA.matcher(sha).matches()) {
            return Optional.empty();
        }
        try {
            String body = http.get()
                    .uri("/repos/" + repository + "/commits/" + sha)
                    .header("Authorization", "Bearer " + token(installationId))
                    .retrieve()
                    .body(String.class);
            JsonNode commit = JSON.readTree(body == null ? "{}" : body);
            if (!commit.path("stats").isObject()) {
                return Optional.empty();
            }
            return Optional.of(new CommitDetails(commit.path("parents").size(),
                    commit.path("stats").path("additions").asInt(0), commit.path("stats").path("deletions").asInt(0)));
        } catch (RestClientException | JacksonException | IllegalStateException e) {
            tokens.remove(installationId); // a revoked token is not tried again
            log.warn("github commit details unavailable: {}", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    @Override
    public Optional<Boolean> installedOnUser(String login) {
        if (jwt == null || login == null || !LOGIN.matcher(login).matches()) {
            return Optional.empty();
        }
        try {
            String body = http.get()
                    .uri("/users/{login}/installation", login)
                    .header("Authorization", "Bearer " + jwt.create(clock.instant()))
                    .retrieve()
                    .body(String.class);
            JsonNode suspended = JSON.readTree(body == null ? "{}" : body).path("suspended_at");
            return Optional.of(suspended.isMissingNode() || suspended.isNull());
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.of(false);
        } catch (RestClientException | JacksonException | IllegalStateException e) {
            log.warn("github installation unknown: {}", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    private String token(long installationId) {
        Instant now = clock.instant();
        Token cached = tokens.get(installationId);
        if (cached != null && cached.expiresAt().minusSeconds(60).isAfter(now)) {
            return cached.value();
        }
        String body = http.post()
                .uri("/app/installations/" + installationId + "/access_tokens")
                .header("Authorization", "Bearer " + jwt.create(now))
                .retrieve()
                .body(String.class);
        JsonNode node = JSON.readTree(body == null ? "{}" : body);
        String value = node.path("token").asString("");
        if (value.isBlank()) {
            throw new IllegalStateException("no installation token");
        }
        Instant expires;
        try {
            expires = Instant.parse(node.path("expires_at").asString(""));
        } catch (DateTimeParseException e) {
            expires = now.plus(Duration.ofMinutes(10));
        }
        tokens.put(installationId, new Token(value, expires));
        return value;
    }
}
