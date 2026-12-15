package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** The scheduled jobs do not share a single thread (report item 28). */
@EnabledIfDockerAvailable
class SchedulingIntegrationTest extends PostgresIntegrationTest {

    // By name: the STOMP broker has its own scheduler.
    @Autowired
    @Qualifier("scheduledJobsScheduler")
    ThreadPoolTaskScheduler scheduler;

    @Test
    void jobsRunOnAPoolOfFourThreads() {
        assertThat(scheduler.getScheduledThreadPoolExecutor().getCorePoolSize()).isEqualTo(4);
        assertThat(scheduler.getThreadNamePrefix()).isEqualTo("scheduling-");
    }

    @Test
    void scheduledJobsRunOnThatPool() throws Exception {
        // The presence publisher runs every 2 seconds; its thread name shows which scheduler ran it.
        java.util.Set<String> names = new java.util.HashSet<>();
        long until = System.currentTimeMillis() + 5000;
        while (System.currentTimeMillis() < until && names.stream().noneMatch(n -> n.startsWith("scheduling-"))) {
            Thread.getAllStackTraces().keySet().forEach(t -> names.add(t.getName()));
            Thread.sleep(100);
        }
        assertThat(names).anyMatch(n -> n.startsWith("scheduling-"));
    }
}
