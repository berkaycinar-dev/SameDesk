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
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Parallel requests of one person cannot get past the room and join limits. */
@EnabledIfDockerAvailable
class RoomLimitRaceIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void parallelRoomCreationStopsAtTheOwnedRoomLimit() throws Exception {
        String token = register();
        List<Integer> statuses = inParallel(8, i -> post("/api/v1/rooms"), token,
                i -> "{\"name\":\"Oda " + i + "\",\"visibility\":\"PUBLIC\",\"maxMembers\":4}");

        assertThat(statuses.stream().filter(s -> s == 201)).hasSize(3);
        assertThat(statuses.stream().filter(s -> s == 409)).hasSize(5);
    }

    @Test
    void parallelJoinsOfOnePersonStopAtTheJoinLimit() throws Exception {
        List<String> codes = new ArrayList<>();
        List<String> roomIds = new ArrayList<>();
        // Three owners with two private rooms each: 6 rooms to join, the limit is 5.
        for (int o = 0; o < 3; o++) {
            String owner = register();
            for (int r = 0; r < 2; r++) {
                MockHttpServletResponse res = send(post("/api/v1/rooms"), owner,
                        "{\"name\":\"Gizli\",\"visibility\":\"PRIVATE\",\"maxMembers\":4}");
                assertThat(res.getStatus()).isEqualTo(201);
                roomIds.add(field(res, "id"));
                codes.add(field(res, "inviteCode"));
            }
        }
        String guest = register();
        List<Integer> statuses = inParallel(6, i -> post("/api/v1/rooms/" + roomIds.get(i) + "/join"), guest,
                i -> "{\"inviteCode\":\"" + codes.get(i) + "\"}");

        assertThat(statuses.stream().filter(s -> s == 200)).hasSize(5);
        assertThat(statuses.stream().filter(s -> s == 409)).hasSize(1);
    }

    private List<Integer> inParallel(int n, java.util.function.IntFunction<
            org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder> request, String token,
            java.util.function.IntFunction<String> body) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(n);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Integer>> futures = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                int index = i;
                Callable<Integer> call = () -> {
                    go.await();
                    return send(request.apply(index), token, body.apply(index)).getStatus();
                };
                futures.add(pool.submit(call));
            }
            go.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> f : futures) {
                statuses.add(f.get());
            }
            return statuses;
        } finally {
            pool.shutdownNow();
        }
    }

    private String register() throws Exception {
        String name = "l" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        MockHttpServletResponse res = send(post("/api/v1/auth/register"), null,
                "{\"email\":\"" + name + "@example.test\",\"username\":\"" + name + "\",\"password\":\"correct-horse-9\"}");
        assertThat(res.getStatus()).isEqualTo(201);
        return field(res, "accessToken");
    }

    private MockHttpServletResponse send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
                                         String token, String json) throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(json)).andReturn().getResponse();
    }

    private static String field(MockHttpServletResponse res, String name) throws Exception {
        Matcher m = Pattern.compile("\"" + name + "\":\"([^\"]*)\"").matcher(res.getContentAsString());
        assertThat(m.find()).as(name + " in " + res.getContentAsString()).isTrue();
        return m.group(1);
    }
}
