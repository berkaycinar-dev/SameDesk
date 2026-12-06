package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;

import com.samedesk.backend.github.GithubUserClient.PushEvent;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** What is read from GitHub's answers (no network). Payloads as GitHub documents them. */
class RestGithubUserClientTest {

    private static final String SHA = "a".repeat(40);

    @Test
    void onlyPushEventsAreReadFromTheEventsList() {
        String body = """
                [
                  {"type": "WatchEvent", "actor": {"id": 77}, "repo": {"name": "x/y"}, "created_at": "2026-12-01T09:00:00Z"},
                  {"type": "PushEvent", "actor": {"id": 77, "login": "alice"}, "repo": {"name": "org/team-repo"},
                   "created_at": "2026-12-01T09:30:00Z",
                   "payload": {"repository_id": 1, "push_id": 555, "ref": "refs/heads/main",
                               "head": "%s", "before": "%s"}},
                  {"type": "PushEvent", "actor": {"id": 77}, "repo": {"name": "org/x"}, "created_at": "bad",
                   "payload": {"push_id": 556, "head": "%s"}}
                ]
                """.formatted(SHA.toUpperCase(), "b".repeat(40), SHA);

        List<PushEvent> pushes = RestGithubUserClient.parseEvents(body);

        assertThat(pushes).containsExactly(new PushEvent(555, 77, "org/team-repo", "b".repeat(40), SHA,
                Instant.parse("2026-12-01T09:30:00Z")));
    }

    @Test
    void compareGivesTheCommitsWithTheirAuthorAccount() {
        String body = """
                {"commits": [{"sha": "%s", "author": {"login": "alice"}},
                             {"sha": "%s", "author": null},
                             {"sha": "nope"}]}
                """.formatted(SHA, "c".repeat(40));

        assertThat(RestGithubUserClient.parseCompare(body)).containsExactly(
                new GithubUserClient.PushedCommit(SHA, "alice"), new GithubUserClient.PushedCommit("c".repeat(40), null));
    }

    @Test
    void aCommitGivesWhatTheRulesNeed() {
        String body = """
                {"sha": "%s", "author": {"login": "alice"}, "commit": {"message": "Add form"},
                 "parents": [{"sha": "x"}], "stats": {"additions": 7, "deletions": 2, "total": 9},
                 "files": [{"filename": "a.js"}, {"filename": "b.js"}]}
                """.formatted(SHA);

        assertThat(RestGithubUserClient.parseCommit(body)).contains(
                new GithubUserClient.CommitInfo(SHA, "alice", "Add form", 1, 2, 7, 2));
        assertThat(RestGithubUserClient.parseCommit("{\"sha\": \"%s\"}".formatted(SHA))).isEmpty();
    }

    @Test
    void thePollIntervalIsNeverShorterThanGithubsDefault() {
        assertThat(RestGithubUserClient.pollInterval("120")).isEqualTo(120);
        assertThat(RestGithubUserClient.pollInterval("10")).isEqualTo(60);
        assertThat(RestGithubUserClient.pollInterval(null)).isEqualTo(60);
        assertThat(RestGithubUserClient.pollInterval("soon")).isEqualTo(60);
    }

    @Test
    void theTokenAnswerKeepsBothExpiries() {
        Instant now = Instant.parse("2026-12-01T10:00:00Z");
        var answer = JsonMapper.builder().build().readTree("""
                {"access_token": "ghu_x", "expires_in": 28800, "refresh_token": "ghr_x",
                 "refresh_token_expires_in": 15897600, "scope": "", "token_type": "bearer"}
                """);

        GithubOAuthClient.UserToken token = RestGithubOAuthClient.token(answer, now);

        assertThat(token.accessToken()).isEqualTo("ghu_x");
        assertThat(token.expiresAt()).isEqualTo(now.plusSeconds(28_800));
        assertThat(token.refreshToken()).isEqualTo("ghr_x");
        assertThat(token.refreshExpiresAt()).isEqualTo(now.plusSeconds(15_897_600));
        assertThat(token.toString()).doesNotContain("ghu_x").doesNotContain("ghr_x");
        assertThat(RestGithubOAuthClient.token(JsonMapper.builder().build().readTree("{\"error\": \"bad_refresh_token\"}"),
                now)).isNull();
    }
}
