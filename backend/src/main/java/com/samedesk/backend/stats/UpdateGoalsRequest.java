package com.samedesk.backend.stats;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** Body of PUT /users/me/goals: both goals in minutes, in the site's limits (30 min - 16 h, 1 h - 112 h). */
public record UpdateGoalsRequest(
        @NotNull @Min(GoalService.DAILY_MIN) @Max(GoalService.DAILY_MAX) Integer dailyMinutes,
        @NotNull @Min(GoalService.WEEKLY_MIN) @Max(GoalService.WEEKLY_MAX) Integer weeklyMinutes) {
}
