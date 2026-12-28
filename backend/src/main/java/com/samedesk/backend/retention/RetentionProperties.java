package com.samedesk.backend.retention;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.retention} (report item 44): how long history is kept. A period of 0 or less keeps the rows
 * for ever. The policy and its reasons are in backend/README.md "Saklama süreleri".
 *
 * @param enabled                  false = the job never deletes anything
 * @param cron                     when the job runs (Spring cron, in {@code zone})
 * @param zone                     time zone of the cron
 * @param batchSize                rows deleted per statement (short transactions, no long locks)
 * @param pointEventsDays          point history (GET /points/me/events); the totals stay (point_totals)
 * @param pointDayTotalsDays       daily leaderboard rows; weekly, monthly and all-time totals stay
 * @param roomSessionsDays         closed room visits and their desk absences
 * @param raceScoresDays           room race rows (invite rooms' weekly scores; public days are cleaned hourly)
 * @param commitCreditsDays        counted GitHub commits (sha, repository)
 * @param pendingRegistrationHours accounts of a private registration whose e-mail link was never opened (R17)
 * @param feedbackDays             messages from the help page feedback form (W19)
 * @param userReportsDays          reports about people (V37), open ones too
 * @param focusDaysDays            the daily focus summary of the profile (Y9); default 0 = kept, the calendar,
 *                                 streaks and level read it (earned badges stay either way, user_badges)
 * @param soloFocusDays            stretches of focus outside a room (Y10, POST /focus/solo); their time stays in
 *                                 focus_days, only the stretch rows (kept against double counting) go
 */
@ConfigurationProperties(prefix = "app.retention")
public record RetentionProperties(
        @DefaultValue("true") boolean enabled,
        @DefaultValue("0 30 3 * * *") String cron,
        @DefaultValue("Europe/Istanbul") String zone,
        @DefaultValue("5000") int batchSize,
        @DefaultValue("730") int pointEventsDays,
        @DefaultValue("400") int pointDayTotalsDays,
        @DefaultValue("365") int roomSessionsDays,
        @DefaultValue("400") int raceScoresDays,
        @DefaultValue("400") int commitCreditsDays,
        @DefaultValue("48") int pendingRegistrationHours,
        @DefaultValue("365") int feedbackDays,
        @DefaultValue("365") int userReportsDays,
        @DefaultValue("0") int focusDaysDays,
        @DefaultValue("400") int soloFocusDays) {
}
