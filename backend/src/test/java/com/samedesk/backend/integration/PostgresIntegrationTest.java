package com.samedesk.backend.integration;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Base of the integration tests: the whole application (security chain, Flyway migrations, JPA, native SQL) on a
 * real PostgreSQL 16 in Docker, the same version as CI and docker-compose. One container is started for the whole
 * run and shared by every test class (Spring also reuses one context); Testcontainers removes it when the JVM ends.
 * Subclasses add {@code @EnabledIfDockerAvailable}: without Docker they are skipped, the unit tests still run.
 * Tests do not clean the database: each one makes its own users and rooms with fresh names.
 */
@SpringBootTest(properties = {
        // Every request comes from the same MockMvc address; the limiter has its own unit tests.
        "app.rate-limit.enabled=false",
        // Background jobs would change rows under the repository tests.
        "app.github.events.enabled=false",
        "app.room-sessions.sweep-interval-ms=3600000",
        // Mail goes to the log here (MAIL_PROVIDER=log), so verification would be required; the room tests make
        // fresh accounts. EmailVerificationGate has its own unit test, the verification flow its own integration test.
        "app.account.require-verified-email=false",
        // The admin panel is closed without a key; AdminPanelIntegrationTest needs it open.
        "app.admin.key=integration-test-only-admin-panel-key"
})
@AutoConfigureMockMvc
public abstract class PostgresIntegrationTest {

    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16.15-bookworm")
            .withDatabaseName("samedesk")
            .withUsername("samedesk")
            .withPassword("integration-test-only");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        if (!POSTGRES.isRunning()) {
            POSTGRES.start();
        }
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }
}
