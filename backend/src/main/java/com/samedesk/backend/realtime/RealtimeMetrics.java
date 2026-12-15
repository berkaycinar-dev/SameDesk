package com.samedesk.backend.realtime;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;
import org.springframework.stereotype.Component;

/** The number of open STOMP connections, for /actuator/prometheus. */
@Component
class RealtimeMetrics implements MeterBinder {

    private final StompRoomAccess access;

    RealtimeMetrics(StompRoomAccess access) {
        this.access = access;
    }

    @Override
    public void bindTo(MeterRegistry registry) {
        Gauge.builder("samedesk.stomp.connections", access, StompRoomAccess::connectionCount)
                .description("Open STOMP (WebSocket) connections").register(registry);
    }
}
