package com.samedesk.backend.github;

import java.time.Duration;
import java.time.Instant;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * When a pushed commit earns race points. Pure: no database, no clock. The push time is when the server
 * received it (commit dates can be set by hand).
 *
 * A commit counts when the person is inside a commit-bonus room and focusing, or pushed it at most
 * focusGraceMinutes after a focus block ended; at most one commit in minGapMinutes and dailyMax in a day.
 */
@Component
@EnableConfigurationProperties(GithubProperties.class)
public class CommitRules {

    /** Why a commit did or did not count. The test endpoint and the logs show it. */
    public enum Outcome {
        CREDITED,
        ALREADY_COUNTED,
        NOT_LINKED,
        NOT_IN_COMMIT_ROOM,
        NOT_FOCUSING,
        TOO_SOON,
        DAILY_LIMIT,
        IGNORED
    }

    private final int points;
    private final Duration minGap;
    private final int dailyMax;
    private final Duration focusGrace;
    private final int minChangedLines;

    public CommitRules(GithubProperties properties) {
        GithubProperties.Commit c = properties.commit();
        this.points = Math.max(0, c.points());
        this.minGap = Duration.ofMinutes(Math.max(0, c.minGapMinutes()));
        this.dailyMax = Math.max(0, c.dailyMax());
        this.focusGrace = Duration.ofMinutes(Math.max(0, c.focusGraceMinutes()));
        this.minChangedLines = Math.max(0, c.minChangedLines());
    }

    public int points() {
        return points;
    }

    public int dailyMax() {
        return dailyMax;
    }

    public Duration minGap() {
        return minGap;
    }

    /** True when focusing now, or the last focus ended at most focusGrace before the push. */
    public boolean focusCovers(boolean focusingNow, Instant focusEndedAt, Instant pushedAt) {
        if (focusingNow) {
            return true;
        }
        return focusEndedAt != null && !focusEndedAt.isAfter(pushedAt)
                && Duration.between(focusEndedAt, pushedAt).compareTo(focusGrace) <= 0;
    }

    /**
     * The limits, checked after the focus rule.
     *
     * @param lastCredited the person's latest counted commit (any room), or null
     * @param countedToday commits counted for the person since the start of the push's day
     */
    public Outcome limits(Instant pushedAt, Instant lastCredited, long countedToday) {
        if (lastCredited != null && Duration.between(lastCredited, pushedAt).compareTo(minGap) < 0) {
            return Outcome.TOO_SOON;
        }
        if (countedToday >= dailyMax) {
            return Outcome.DAILY_LIMIT;
        }
        return Outcome.CREDITED;
    }

    /**
     * The size and merge check with the details read as the App: a commit with more than one parent is a merge,
     * and it must change at least minChangedLines lines (added + deleted).
     */
    public boolean substantial(GithubAppClient.CommitDetails details) {
        return details.parents() <= 1 && details.changedLines() >= minChangedLines;
    }

    /** Merge commits, bot commits and pushes that touch no file do not count (from the push payload alone). */
    public static boolean worthCounting(String message, String authorLogin, int filesTouched) {
        if (filesTouched <= 0) {
            return false;
        }
        if (authorLogin != null && authorLogin.endsWith("[bot]")) {
            return false;
        }
        return message == null || !message.startsWith("Merge ");
    }
}
