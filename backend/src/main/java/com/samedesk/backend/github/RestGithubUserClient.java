package com.samedesk.backend.github;

import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link GithubUserClient} over HTTPS with the person's user token: GET /users/{login}/events,
 * GET /repos/{owner}/{repo}/compare/{before}...{head} and GET /repos/{owner}/{repo}/commits/{sha}.
 * Tokens are never logged.
 */
@Component
public class RestGithubUserClient implements GithubUserClient {

    /** GitHub's usual X-Poll-Interval; used when the header is missing. */
    static final int DEFAULT_POLL_SECONDS = 60;

    private static final Logger log = LoggerFactory.getLogger(RestGithubUserClient.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern REPOSITORY = Pattern.compile("[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}");
    private static final Pattern SHA = Pattern.compile("[0-9a-f]{40}");
    private static final Pattern LOGIN = Pattern.compile("[A-Za-z0-9][A-Za-z0-9-]{0,38}");
    private static final String NO_COMMIT = "0".repeat(40);
    /** A push this long is not walked commit by commit (compare lists at most 250 anyway). */
    private static final int MAX_COMMITS = 100;

    private final RestClient http;

    public RestGithubUserClient() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(3));
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.http = RestClient.builder()
                .requestFactory(factory)
                .baseUrl("https://api.github.com")
                .defaultHeader("User-Agent", "samedesk-backend")
                .defaultHeader("Accept", "application/vnd.github+json")
                .defaultHeader("X-GitHub-Api-Version", "2022-11-28")
                .build();
    }

    @Override
    public EventsPage pushEvents(String token, String login, String etag) {
        if (token == null || login == null || !LOGIN.matcher(login).matches()) {
            return EventsPage.of(Status.FAILED, DEFAULT_POLL_SECONDS);
        }
        try {
            ResponseEntity<String> res = http.get()
                    .uri("/users/{login}/events?per_page=100", login)
                    .header("Authorization", "Bearer " + token)
                    .headers(h -> {
                        if (etag != null && !etag.isBlank()) {
                            h.set("If-None-Match", etag);
                        }
                    })
                    .retrieve()
                    .onStatus(s -> s.value() == HttpStatus.NOT_MODIFIED.value(), (req, r) -> { })
                    .toEntity(String.class);
            int poll = pollInterval(res.getHeaders().getFirst("X-Poll-Interval"));
            if (res.getStatusCode().value() == HttpStatus.NOT_MODIFIED.value()) {
                return EventsPage.of(Status.NOT_MODIFIED, poll);
            }
            return new EventsPage(Status.OK, parseEvents(res.getBody()), res.getHeaders().getETag(), poll);
        } catch (HttpClientErrorException.Unauthorized e) {
            return EventsPage.of(Status.UNAUTHORIZED, DEFAULT_POLL_SECONDS);
        } catch (RestClientException | JacksonException e) {
            log.warn("github events unavailable: {}", e.getClass().getSimpleName());
            return EventsPage.of(Status.FAILED, DEFAULT_POLL_SECONDS);
        }
    }

    @Override
    public Optional<List<PushedCommit>> pushedCommits(String token, String repository, String before, String head) {
        if (token == null || !validRepository(repository) || !validSha(head)) {
            return Optional.empty();
        }
        try {
            if (!validSha(before) || NO_COMMIT.equals(before)) {
                // A new branch: before is all zeros and compare would list the whole history. Only its head counts.
                return commit(token, repository, head).map(c -> List.of(new PushedCommit(c.sha(), c.authorLogin())));
            }
            String body = http.get()
                    .uri("/repos/" + repository + "/compare/" + before + "..." + head + "?per_page=" + MAX_COMMITS)
                    .header("Authorization", "Bearer " + token)
                    .retrieve()
                    .body(String.class);
            return Optional.of(parseCompare(body));
        } catch (RestClientException | JacksonException e) {
            log.warn("github compare unavailable: {}", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    @Override
    public Optional<CommitInfo> commit(String token, String repository, String sha) {
        if (token == null || !validRepository(repository) || !validSha(sha)) {
            return Optional.empty();
        }
        try {
            String body = http.get()
                    .uri("/repos/" + repository + "/commits/" + sha)
                    .header("Authorization", "Bearer " + token)
                    .retrieve()
                    .body(String.class);
            return parseCommit(body);
        } catch (RestClientException | JacksonException e) {
            log.warn("github commit unavailable: {}", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    /** PushEvent entries of an events page; anything else (and unreadable entries) is skipped. */
    static List<PushEvent> parseEvents(String body) {
        List<PushEvent> out = new ArrayList<>();
        for (JsonNode e : JSON.readTree(body == null ? "[]" : body)) {
            if (!"PushEvent".equals(e.path("type").asString(""))) {
                continue;
            }
            Instant created;
            try {
                created = Instant.parse(e.path("created_at").asString(""));
            } catch (DateTimeParseException ex) {
                continue;
            }
            JsonNode payload = e.path("payload");
            long pushId = payload.path("push_id").asLong(0);
            String head = payload.path("head").asString("").toLowerCase(Locale.ROOT);
            if (pushId <= 0 || !validSha(head)) {
                continue;
            }
            out.add(new PushEvent(pushId, e.path("actor").path("id").asLong(0), e.path("repo").path("name").asString(""),
                    payload.path("before").asString("").toLowerCase(Locale.ROOT), head, created));
        }
        return out;
    }

    static List<PushedCommit> parseCompare(String body) {
        List<PushedCommit> out = new ArrayList<>();
        for (JsonNode c : JSON.readTree(body == null ? "{}" : body).path("commits")) {
            String sha = c.path("sha").asString("").toLowerCase(Locale.ROOT);
            if (validSha(sha)) {
                out.add(new PushedCommit(sha, c.path("author").path("login").asString(null)));
            }
        }
        return out;
    }

    static Optional<CommitInfo> parseCommit(String body) {
        JsonNode c = JSON.readTree(body == null ? "{}" : body);
        String sha = c.path("sha").asString("").toLowerCase(Locale.ROOT);
        if (!validSha(sha) || !c.path("stats").isObject()) {
            return Optional.empty();
        }
        return Optional.of(new CommitInfo(sha, c.path("author").path("login").asString(null),
                c.path("commit").path("message").asString(""), c.path("parents").size(), c.path("files").size(),
                c.path("stats").path("additions").asInt(0), c.path("stats").path("deletions").asInt(0)));
    }

    static int pollInterval(String header) {
        try {
            return header == null ? DEFAULT_POLL_SECONDS : Math.max(DEFAULT_POLL_SECONDS, Integer.parseInt(header.trim()));
        } catch (NumberFormatException e) {
            return DEFAULT_POLL_SECONDS;
        }
    }

    private static boolean validRepository(String repository) {
        return repository != null && REPOSITORY.matcher(repository).matches();
    }

    private static boolean validSha(String sha) {
        return sha != null && SHA.matcher(sha).matches();
    }
}
