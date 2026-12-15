package com.samedesk.backend.common.observability;

import com.samedesk.backend.room.RoomSessionRepository;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;

/**
 * Metrics for operations (R29). Spring Boot already provides http.server.requests (5xx rate, per route) and the
 * hikaricp.* pool gauges (wait time, pending threads); this adds the application's own numbers and guards the
 * scrape path.
 */
@Configuration
public class MetricsConfig {

    @Bean
    SecurityMetrics securityMetrics(MeterRegistry registry) {
        return new SecurityMetrics(registry);
    }

    /** Rooms with someone inside (an open session) right now. One cheap count per scrape. */
    @Bean
    MeterBinder activeRoomsMetric(RoomSessionRepository sessions) {
        return registry -> Gauge.builder("samedesk.rooms.active", (Supplier<Number>) sessions::countActiveRooms)
                .description("Rooms with at least one person inside").register(registry);
    }

    @Bean
    FilterRegistrationBean<MetricsAccessFilter> metricsAccessFilter(@Value("${app.metrics.token:}") String token) {
        var registration = new FilterRegistrationBean<>(new MetricsAccessFilter(token));
        registration.addUrlPatterns(MetricsAccessFilter.PATH);
        // Before Spring Security, which lets this path through (SecurityConfig).
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE + 5);
        return registration;
    }
}
