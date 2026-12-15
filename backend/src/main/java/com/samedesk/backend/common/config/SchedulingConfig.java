package com.samedesk.backend.common.config;

import org.springframework.boot.task.ThreadPoolTaskSchedulerBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;

/**
 * Turns on @Scheduled jobs (session sweeper, presence snapshots, clean-ups, GitHub events poller) and gives them
 * their own pool, sized by {@code spring.task.scheduling.pool.size} (application.yml, 4).
 * <p>
 * Spring Boot does not make its own task scheduler here: the STOMP broker's {@code messageBrokerTaskScheduler}
 * already exists, and the jobs would otherwise run on that one (as many threads as CPUs, one on a small server),
 * so a slow GitHub call would hold back the 2-second presence snapshots and the session sweeper.
 */
@Configuration
@EnableScheduling
public class SchedulingConfig implements SchedulingConfigurer {

    private final ThreadPoolTaskSchedulerBuilder builder;

    public SchedulingConfig(ThreadPoolTaskSchedulerBuilder builder) {
        this.builder = builder;
    }

    @Bean
    ThreadPoolTaskScheduler scheduledJobsScheduler() {
        return builder.build();
    }

    @Override
    public void configureTasks(ScheduledTaskRegistrar registrar) {
        registrar.setTaskScheduler(scheduledJobsScheduler());
    }
}
