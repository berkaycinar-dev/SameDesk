package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.github.CommitRules.Outcome;
import com.samedesk.backend.github.GithubUserClient.CommitInfo;
import com.samedesk.backend.github.GithubUserClient.EventsPage;
import com.samedesk.backend.github.GithubUserClient.PushEvent;
import com.samedesk.backend.github.GithubUserClient.PushedCommit;
import com.samedesk.backend.github.GithubUserClient.Status;
import com.samedesk.backend.race.FocusSpanRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Unit test: GitHub, the token store and the crediting are mocks. No Spring, no network. */
class GithubEventsServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final Instant PUSHED = NOW.minusSeconds(1800);
    private static final UUID ME = UUID.randomUUID();
    private static final GithubLink ALICE = new GithubLink(ME, 77, "alice", NOW.minusSeconds(86_400));
    private static final String A = "a".repeat(40);
    private static final String B = "b".repeat(40);
    private static final String BEFORE = "1".repeat(40);

    private final GithubLinkRepository links = mock(GithubLinkRepository.class);
    private final FocusSpanRepository spans = mock(FocusSpanRepository.class);
    private final GithubTokenService tokens = mock(GithubTokenService.class);
    private final GithubUserClient github = mock(GithubUserClient.class);
    private final CommitCreditService commits = mock(CommitCreditService.class);
    private final GithubProperties properties = GithubTestData.properties(false, "Iv1.abc");
    private final MovableClock clock = new MovableClock(NOW);
    private final GithubEventsService service = new GithubEventsService(properties, links, spans, tokens, github,
            commits, new CommitRules(properties), clock);

    @BeforeEach
    void someoneFocusedLately() {
        when(spans.findUsersFocusedSince(any())).thenReturn(List.of(ME));
        when(links.findById(ME)).thenReturn(Optional.of(ALICE));
        when(tokens.accessToken(ME)).thenReturn(Optional.of("ghu_x"));
        when(commits.precheckLate(ME, PUSHED)).thenReturn(Outcome.CREDITED);
    }

    @Test
    void aPushToARepositoryWithoutTheAppIsCreditedAtItsPushTime() {
        page(push(1, 77, "org/team-repo"));
        when(github.pushedCommits("ghu_x", "org/team-repo", BEFORE, B))
                .thenReturn(Optional.of(List.of(new PushedCommit(A, "alice"), new PushedCommit(B, "alice"))));
        when(github.commit("ghu_x", "org/team-repo", A)).thenReturn(Optional.of(info(A, "alice", "Add login", 0, 0)));
        when(github.commit("ghu_x", "org/team-repo", B)).thenReturn(Optional.of(info(B, "alice", "Fix form", 2, 10)));
        when(commits.creditLate(ME, B, "org/team-repo", PUSHED)).thenReturn(credited());

        assertThat(service.pollDue()).isEqualTo(1);

        // A touched no file (same rule as the webhook); B counted; at most one per push with the 5 minute gap
        verify(commits, never()).creditLate(eq(ME), eq(A), any(), any());
        verify(commits).creditLate(ME, B, "org/team-repo", PUSHED);
        verify(spans).findUsersFocusedSince(NOW.minusSeconds(6 * 3600)); // who focused in the last 6 hours
    }

    @Test
    void commitsOfOtherAuthorsMergesAndTinyCommitsDoNotCount() {
        page(push(1, 77, "org/repo"));
        when(github.pushedCommits(any(), any(), any(), any())).thenReturn(Optional.of(List.of(
                new PushedCommit(A, "bob"), new PushedCommit(B, "alice"), new PushedCommit("c".repeat(40), "alice"))));
        when(github.commit("ghu_x", "org/repo", B)).thenReturn(Optional.of(
                new CommitInfo(B, "alice", "Merge branch 'main'", 2, 3, 40, 2)));
        when(github.commit("ghu_x", "org/repo", "c".repeat(40))).thenReturn(Optional.of(
                new CommitInfo("c".repeat(40), "alice", "typo", 1, 1, 1, 1)));

        assertThat(service.pollDue()).isZero();

        verify(github, never()).commit(any(), any(), eq(A)); // someone else's commit: no call spent on it
        verify(commits, never()).creditLate(any(), any(), any(), any());
    }

    @Test
    void aPushWhenThePersonCouldNotEarnPointsCostsNoFurtherCalls() {
        page(push(1, 77, "org/repo"));
        when(commits.precheckLate(ME, PUSHED)).thenReturn(Outcome.NOT_FOCUSING);

        service.pollDue();

        verify(github, never()).pushedCommits(any(), any(), any(), any());
    }

    @Test
    void anotherActorsPushInTheListIsIgnored() {
        page(push(1, 999, "org/repo"));

        service.pollDue();

        verify(commits, never()).precheckLate(any(), any());
    }

    @Test
    void aCommitAlreadyCountedByTheWebhookIsNotReadAgain() {
        page(push(1, 77, "me/repo"));
        when(github.pushedCommits(any(), any(), any(), any())).thenReturn(Optional.of(List.of(new PushedCommit(B, "alice"))));
        when(commits.counted(B)).thenReturn(true);

        assertThat(service.pollDue()).isZero();
        verify(github, never()).commit(any(), any(), any());
    }

    @Test
    void theNextPollWaitsForGithubsIntervalAndSendsTheEtag() {
        when(github.pushEvents("ghu_x", "alice", null))
                .thenReturn(new EventsPage(Status.OK, List.of(), "\"etag-1\"", 60));
        when(github.pushEvents("ghu_x", "alice", "\"etag-1\""))
                .thenReturn(EventsPage.of(Status.NOT_MODIFIED, 120));

        service.pollDue();
        clock.now = NOW.plusSeconds(30);
        service.pollDue(); // too early: GitHub asked for 60 seconds
        verify(github, times(1)).pushEvents(anyString(), anyString(), any());

        clock.now = NOW.plusSeconds(61);
        service.pollDue();
        verify(github).pushEvents("ghu_x", "alice", "\"etag-1\"");
    }

    @Test
    void aPushHandledOnceIsNotHandledAgain() {
        page(push(1, 77, "org/repo"));
        when(github.pushedCommits(any(), any(), any(), any())).thenReturn(Optional.of(List.of()));

        service.pollDue();
        clock.now = NOW.plusSeconds(61);
        service.pollDue();

        verify(commits, times(1)).precheckLate(ME, PUSHED);
    }

    @Test
    void aPushGithubCouldNotShowIsTriedAgainAndTheEtagIsNotKept() {
        page(push(1, 77, "org/repo"));
        when(github.pushedCommits(any(), any(), any(), any())).thenReturn(Optional.empty());

        service.pollDue();
        clock.now = NOW.plusSeconds(61);
        service.pollDue();

        verify(github, times(2)).pushEvents("ghu_x", "alice", null);
        verify(commits, times(2)).precheckLate(ME, PUSHED);
    }

    @Test
    void aRevokedTokenIsDropped() {
        when(github.pushEvents(any(), any(), any())).thenReturn(EventsPage.of(Status.UNAUTHORIZED, 60));

        service.pollDue();

        verify(tokens).remove(ME);
    }

    @Test
    void withoutAUsableTokenGithubIsNotAsked() {
        when(tokens.accessToken(ME)).thenReturn(Optional.empty());

        service.pollDue();

        verifyNoInteractions(github);
    }

    @Test
    void offInDevModeOrWhenDisabled() {
        GithubProperties dev = GithubTestData.properties(true, "");
        GithubEventsService devService = new GithubEventsService(dev, links, spans, tokens, github, commits,
                new CommitRules(dev), clock);

        assertThat(devService.pollDue()).isZero();
        verifyNoInteractions(spans, github);
    }

    // ---------- helpers ----------

    private void page(PushEvent... pushes) {
        when(github.pushEvents(eq("ghu_x"), eq("alice"), any()))
                .thenReturn(new EventsPage(Status.OK, List.of(pushes), "\"etag\"", 60));
    }

    private static PushEvent push(long id, long actor, String repository) {
        return new PushEvent(id, actor, repository, BEFORE, B, PUSHED);
    }

    private static CommitInfo info(String sha, String author, String message, int files, int lines) {
        return new CommitInfo(sha, author, message, 1, files, lines, 0);
    }

    private static CommitCreditService.Result credited() {
        return new CommitCreditService.Result(Outcome.CREDITED, UUID.randomUUID(), 5);
    }

    private static final class MovableClock extends Clock {
        Instant now;

        MovableClock(Instant now) {
            this.now = now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
