package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Report 2, 3.3: parallel private registrations for one address all get 202 (one account), never a 500. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = "app.account.private-registration=true")
class PrivateRegistrationRaceIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;

    @Test
    void parallelRegistrationsForOneAddressAllGet202() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String tag = UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String email = "race" + tag + "@example.test";
        int callers = 8;
        ExecutorService pool = Executors.newFixedThreadPool(callers);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < callers; i++) {
                String username = "r" + tag + i;
                Callable<Integer> call = () -> {
                    go.await();
                    return api.send(post("/api/v1/auth/register"), null, "{\"email\":\"" + email + "\",\"username\":\""
                            + username + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus();
                };
                results.add(pool.submit(call));
            }
            go.countDown();
            for (Future<Integer> result : results) {
                assertThat(result.get()).isEqualTo(202);
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(jdbc.queryForObject("select count(*) from users where email = ?", Long.class, email)).isOne();
    }
}
