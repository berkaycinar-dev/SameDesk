package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;

import com.samedesk.backend.github.CommitRules.Outcome;
import java.time.Instant;
import org.junit.jupiter.api.Test;

/** Pure rules: no Spring, no clock. */
class CommitRulesTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");

    private final CommitRules rules = new CommitRules(GithubTestData.properties(false, ""));

    @Test
    void defaultsMatchTheProductRules() {
        assertThat(rules.points()).isEqualTo(5);
        assertThat(rules.minGap().toMinutes()).isEqualTo(5);
        assertThat(rules.dailyMax()).isEqualTo(100);
    }

    @Test
    void theGapIsMeasuredBothWaysForALateFoundPush() {
        // a counted commit 2 minutes after the push (the late path finds pushes out of order)
        assertThat(rules.limits(NOW, NOW.plusSeconds(120), 0)).isEqualTo(Outcome.TOO_SOON);
        assertThat(rules.limits(NOW, NOW.plusSeconds(300), 0)).isEqualTo(Outcome.CREDITED);
        assertThat(rules.limits(NOW, NOW.minusSeconds(120), 0)).isEqualTo(Outcome.TOO_SOON);
    }

    @Test
    void focusingNowAlwaysCovers() {
        assertThat(rules.focusCovers(true, null, NOW)).isTrue();
    }

    @Test
    void tenMinutesAfterAFocusStillCountsElevenDoNot() {
        assertThat(rules.focusCovers(false, NOW.minusSeconds(600), NOW)).isTrue();
        assertThat(rules.focusCovers(false, NOW.minusSeconds(601), NOW)).isFalse();
        assertThat(rules.focusCovers(false, null, NOW)).isFalse();
    }

    @Test
    void aFocusEndingAfterThePushDoesNotCover() {
        assertThat(rules.focusCovers(false, NOW.plusSeconds(5), NOW)).isFalse();
    }

    @Test
    void oneCommitInFiveMinutes() {
        assertThat(rules.limits(NOW, NOW.minusSeconds(299), 1)).isEqualTo(Outcome.TOO_SOON);
        assertThat(rules.limits(NOW, NOW.minusSeconds(300), 1)).isEqualTo(Outcome.CREDITED);
        assertThat(rules.limits(NOW, null, 0)).isEqualTo(Outcome.CREDITED);
    }

    @Test
    void atMostAHundredADay() {
        assertThat(rules.limits(NOW, null, 99)).isEqualTo(Outcome.CREDITED);
        assertThat(rules.limits(NOW, null, 100)).isEqualTo(Outcome.DAILY_LIMIT);
    }

    @Test
    void mergeBotAndEmptyCommitsDoNotCount() {
        assertThat(CommitRules.worthCounting("Fix timer", "alice", 2)).isTrue();
        assertThat(CommitRules.worthCounting("Merge branch 'main' into x", "alice", 3)).isFalse();
        assertThat(CommitRules.worthCounting("Bump deps", "dependabot[bot]", 1)).isFalse();
        assertThat(CommitRules.worthCounting("Empty", "alice", 0)).isFalse();
    }

    @Test
    void withCommitDetailsMergesAndTinyCommitsDoNotCount() {
        assertThat(rules.substantial(new GithubAppClient.CommitDetails(1, 2, 1))).isTrue();   // 3 lines
        assertThat(rules.substantial(new GithubAppClient.CommitDetails(1, 1, 1))).isFalse();  // 2 lines
        assertThat(rules.substantial(new GithubAppClient.CommitDetails(2, 50, 9))).isFalse(); // merge
        assertThat(rules.substantial(new GithubAppClient.CommitDetails(0, 10, 0))).isTrue();  // first commit
    }
}
