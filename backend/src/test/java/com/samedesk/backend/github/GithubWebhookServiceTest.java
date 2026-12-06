package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.github.CommitRules.Outcome;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Unit test: signature check and push filtering. The credit service is a mock. */
class GithubWebhookServiceTest {

    private static final UUID ME = UUID.randomUUID();
    private static final long GITHUB_ID = 4242L;
    private static final String SHA1 = "1".repeat(40);
    private static final String SHA2 = "2".repeat(40);
    private static final long INSTALLATION = 777L;

    private final GithubLinkRepository links = mock(GithubLinkRepository.class);
    private final CommitCreditService commits = mock(CommitCreditService.class);
    private final GithubAppClient app = mock(GithubAppClient.class);
    private final GithubProperties properties = GithubTestData.properties(false, "");
    private final GithubInstallationService installations = mock(GithubInstallationService.class);
    private final GithubWebhookService service =
            new GithubWebhookService(properties, links, commits, new CommitRules(properties), app, installations);

    @BeforeEach
    void couldEarnPoints() {
        when(commits.precheck(ME)).thenReturn(Outcome.CREDITED);
    }

    @Test
    void signatureIsCheckedOverTheRawBody() {
        byte[] body = "{\"zen\":\"hi\"}".getBytes(StandardCharsets.UTF_8);
        String good = WebhookSignature.sign("s3cret", body);

        assertThat(WebhookSignature.valid("s3cret", body, good)).isTrue();
        assertThat(WebhookSignature.valid("other", body, good)).isFalse();
        assertThat(WebhookSignature.valid("s3cret", "{\"zen\":\"ho\"}".getBytes(StandardCharsets.UTF_8), good)).isFalse();
        assertThat(WebhookSignature.valid("s3cret", body, null)).isFalse();
        assertThat(WebhookSignature.valid("s3cret", body, "sha256=zz")).isFalse();
        assertThat(WebhookSignature.valid("s3cret", body, good.substring(7))).isFalse(); // no prefix
        assertThat(WebhookSignature.valid("", body, "sha256=" + "0".repeat(64))).isFalse();
    }

    @Test
    void anUnsignedPushIsRefused() {
        byte[] body = push(commit(SHA1, true, "alice", "Fix", 1)).getBytes(StandardCharsets.UTF_8);

        GithubWebhookService.Reply reply = service.handle("push", "sha256=" + "0".repeat(64), body);

        assertThat(reply.status()).isEqualTo(401);
        verifyNoInteractions(commits, links);
    }

    @Test
    void withoutAWebhookSecretEverythingIsRefused() {
        GithubProperties p = new GithubProperties("", "", "", "", "", "", "http://x", true,
                new GithubProperties.Commit(5, 10, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6));
        GithubWebhookService noSecret = new GithubWebhookService(p, links, commits, new CommitRules(p), app, installations);
        byte[] body = "{}".getBytes(StandardCharsets.UTF_8);

        assertThat(noSecret.handle("ping", WebhookSignature.sign("x", body), body).status()).isEqualTo(403);
    }

    @Test
    void pingIsAnswered() {
        assertThat(signed("ping", "{\"zen\":\"x\"}").status()).isEqualTo(200);
    }

    @Test
    void otherEventsAreIgnored() {
        assertThat(signed("issues", "{}").status()).isEqualTo(202);
        verifyNoInteractions(commits);
    }

    @Test
    void aPushFromSomeoneNotLinkedIsIgnored() {
        when(links.findByGithubUserId(GITHUB_ID)).thenReturn(Optional.empty());

        assertThat(signed("push", push(commit(SHA1, true, "alice", "Fix", 1))).status()).isEqualTo(202);
        verifyNoInteractions(commits);
    }

    @Test
    void ownDistinctCommitsAreCredited() {
        linked();
        when(commits.credit(eq(ME), anyString(), eq("alice/app")))
                .thenReturn(new CommitCreditService.Result(Outcome.CREDITED, UUID.randomUUID(), 5))
                .thenReturn(new CommitCreditService.Result(Outcome.TOO_SOON, null, 0));

        GithubWebhookService.Reply reply = signed("push",
                push(commit(SHA1, true, "Alice", "Fix", 1) + "," + commit(SHA2, true, "alice", "More", 2)));

        assertThat(reply.status()).isEqualTo(200);
        assertThat(reply.credited()).isEqualTo(1);
        // one commit in 5 minutes: after the first counts, the rest of the push is not even tried
        verify(commits, times(1)).credit(eq(ME), anyString(), eq("alice/app"));
    }

    @Test
    void anAlreadyCountedCommitDoesNotStopTheNextOne() {
        linked();
        when(commits.credit(ME, SHA1, "alice/app")).thenReturn(new CommitCreditService.Result(Outcome.ALREADY_COUNTED, null, 0));
        when(commits.credit(ME, SHA2, "alice/app")).thenReturn(new CommitCreditService.Result(Outcome.CREDITED, UUID.randomUUID(), 5));

        GithubWebhookService.Reply reply = signed("push",
                push(commit(SHA1, true, "alice", "Fix", 1) + "," + commit(SHA2, true, "alice", "More", 1)));

        assertThat(reply.credited()).isEqualTo(1);
    }

    @Test
    void whenThePersonCannotEarnPointsNowNothingIsCreditedOrFetched() {
        linked();
        when(commits.precheck(ME)).thenReturn(Outcome.NOT_FOCUSING);
        when(app.configured()).thenReturn(true);

        GithubWebhookService.Reply reply = signed("push", push(commit(SHA1, true, "alice", "Fix", 1)));

        assertThat(reply.status()).isEqualTo(200);
        assertThat(reply.credited()).isZero();
        verify(commits, never()).credit(any(), anyString(), anyString());
        verify(app, never()).commit(anyLong(), anyString(), anyString());
    }

    @Test
    void withTheAppKeyMergesAndTinyCommitsAreSkipped() {
        linked();
        when(app.configured()).thenReturn(true);
        String merge = "3".repeat(40);
        when(app.commit(INSTALLATION, "alice/app", SHA1)).thenReturn(Optional.of(new GithubAppClient.CommitDetails(1, 1, 1)));
        when(app.commit(INSTALLATION, "alice/app", merge)).thenReturn(Optional.of(new GithubAppClient.CommitDetails(2, 40, 0)));
        when(app.commit(INSTALLATION, "alice/app", SHA2)).thenReturn(Optional.of(new GithubAppClient.CommitDetails(1, 2, 1)));
        when(commits.credit(ME, SHA2, "alice/app")).thenReturn(new CommitCreditService.Result(Outcome.CREDITED, UUID.randomUUID(), 5));

        GithubWebhookService.Reply reply = signed("push", push(String.join(",",
                commit(SHA1, true, "alice", "Typo", 1),         // 2 lines: too small
                commit(merge, true, "alice", "Combine work", 3),  // two parents: a merge, whatever the message
                commit(SHA2, true, "alice", "Feature", 1))));     // 3 lines: counts

        assertThat(reply.credited()).isEqualTo(1);
        verify(commits, never()).credit(ME, SHA1, "alice/app");
        verify(commits, never()).credit(ME, merge, "alice/app");
    }

    @Test
    void unreadableDetailsFallBackToThePayloadChecks() {
        linked();
        when(app.configured()).thenReturn(true);
        when(app.commit(anyLong(), anyString(), anyString())).thenReturn(Optional.empty());
        when(commits.credit(ME, SHA1, "alice/app")).thenReturn(new CommitCreditService.Result(Outcome.CREDITED, UUID.randomUUID(), 5));

        assertThat(signed("push", push(commit(SHA1, true, "alice", "Fix", 1))).credited()).isEqualTo(1);
    }

    @Test
    void botCommitsAreSkipped() {
        when(links.findByGithubUserId(GITHUB_ID))
                .thenReturn(Optional.of(new GithubLink(ME, GITHUB_ID, "dependabot[bot]", Instant.EPOCH)));

        signed("push", push(commit(SHA1, true, "dependabot[bot]", "Bump", 1)));

        verify(commits, never()).credit(any(), anyString(), anyString());
    }

    @Test
    void nonDistinctOthersMergesAndEmptyCommitsAreSkipped() {
        linked();

        signed("push", push(String.join(",",
                commit(SHA1, false, "alice", "Fix", 1),            // already in the repository
                commit(SHA2, true, "bob", "Fix", 1),               // someone else's commit
                commit("3".repeat(40), true, "alice", "Merge pull request #1", 2),
                commit("4".repeat(40), true, "alice", "Nothing", 0),
                commit("not-a-sha", true, "alice", "Fix", 1))));

        verify(commits, never()).credit(any(), anyString(), anyString());
    }

    @Test
    void aBrokenPayloadIsABadRequest() {
        assertThat(signed("push", "{not json").status()).isEqualTo(400);
    }

    // ---------- installation events ----------

    @Test
    void installingTheAppOnALinkedAccountIsRemembered() {
        linked();

        assertThat(signed("installation", installation("created")).status()).isEqualTo(200);
        signed("installation", installation("unsuspend"));

        verify(installations, times(2)).remember(GITHUB_ID, true);
        verifyNoInteractions(commits);
    }

    @Test
    void removingOrSuspendingTheAppIsRemembered() {
        linked();

        signed("installation", installation("deleted"));
        signed("installation", installation("suspend"));

        verify(installations, times(2)).remember(GITHUB_ID, false);
    }

    @Test
    void changedRepositoriesMakeTheNextCheckAskGithub() {
        linked();

        assertThat(signed("installation_repositories", installation("added")).status()).isEqualTo(200);
        signed("installation_repositories", installation("removed"));

        verify(installations, times(2)).forget(GITHUB_ID);
    }

    @Test
    void installationEventsOfAccountsNotLinkedAreIgnored() {
        assertThat(signed("installation", installation("created")).status()).isEqualTo(202);
        verifyNoInteractions(installations);
    }

    @Test
    void anUnsignedInstallationEventIsRefused() {
        byte[] body = installation("deleted").getBytes(StandardCharsets.UTF_8);

        assertThat(service.handle("installation", "sha256=" + "0".repeat(64), body).status()).isEqualTo(401);
        verifyNoInteractions(installations, links);
    }

    private static String installation(String action) {
        return "{\"action\":\"" + action + "\",\"installation\":{\"id\":" + INSTALLATION
                + ",\"account\":{\"id\":" + GITHUB_ID + ",\"login\":\"alice\",\"type\":\"User\"}},"
                + "\"sender\":{\"id\":" + GITHUB_ID + ",\"login\":\"alice\"}}";
    }

    // ---------- helpers ----------

    private void linked() {
        when(links.findByGithubUserId(GITHUB_ID))
                .thenReturn(Optional.of(new GithubLink(ME, GITHUB_ID, "alice", Instant.EPOCH)));
    }

    private GithubWebhookService.Reply signed(String event, String json) {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        return service.handle(event, WebhookSignature.sign(GithubTestData.WEBHOOK_SECRET, body), body);
    }

    private static String push(String commits) {
        return "{\"ref\":\"refs/heads/main\",\"repository\":{\"full_name\":\"alice/app\"},"
                + "\"installation\":{\"id\":" + INSTALLATION + "},"
                + "\"sender\":{\"id\":" + GITHUB_ID + ",\"login\":\"alice\"},\"commits\":[" + commits + "]}";
    }

    private static String commit(String sha, boolean distinct, String author, String message, int files) {
        String modified = files == 0 ? "[]" : "[" + "\"f.txt\",".repeat(files - 1) + "\"f.txt\"]";
        return "{\"id\":\"" + sha + "\",\"distinct\":" + distinct + ",\"message\":\"" + message + "\","
                + "\"author\":{\"name\":\"A\",\"username\":\"" + author + "\"},"
                + "\"added\":[],\"removed\":[],\"modified\":" + modified + "}";
    }
}
