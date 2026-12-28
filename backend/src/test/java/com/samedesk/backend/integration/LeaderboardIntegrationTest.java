package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.samedesk.backend.point.PointPeriod;
import com.samedesk.backend.point.PointTotalsRepository;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * Leaderboard (R6/R38) and the running totals behind it and behind GET /points/me (R37), on PostgreSQL. Other tests
 * share the database, so the points here are far above anything they write and every check looks at our own rows.
 */
@EnabledIfDockerAvailable
class LeaderboardIntegrationTest extends PostgresIntegrationTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;
    @Autowired
    PointTotalsRepository totals;
    @Autowired
    JdbcTemplate jdbc;

    private AccountApi api;

    @BeforeEach
    void setUp() {
        api = new AccountApi(mvc);
    }

    private static LocalDate today() {
        return Instant.now().atZone(ZoneId.of("Europe/Istanbul")).toLocalDate();
    }

    private JsonNode read(MockHttpServletResponse res) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return JSON.readTree(res.getContentAsString());
    }

    @Test
    void addKeepsAllTimeAndPeriodRowsInStepAndSummaryReadsThem() throws Exception {
        AccountApi.Account me = api.register();
        UUID id = UUID.fromString(me.id());
        totals.add(id, 25, 1500, today(), Instant.now());
        totals.add(id, 60, 3000, today(), Instant.now());
        totals.add(id, 25, 1500, today().minusDays(40), Instant.now()); // an older month

        assertThat(totals.total(id)).isEqualTo(new PointTotalsRepository.Totals(110, 3, 6000));
        assertThat(totals.inPeriod(id, PointPeriod.DAY, today())).isEqualTo(new PointTotalsRepository.Totals(85, 2, 4500));
        assertThat(totals.inPeriod(id, PointPeriod.MONTH, PointPeriod.MONTH.start(today())).points()).isEqualTo(85);

        JsonNode summary = read(api.send(get("/api/v1/points/me"), me.accessToken(), null));
        assertThat(summary.get("totalPoints").asLong()).isEqualTo(110);
        assertThat(summary.get("todayPoints").asLong()).isEqualTo(85);
        assertThat(summary.get("completedBlocks").asLong()).isEqualTo(3);
        assertThat(summary.get("focusSeconds").asLong()).isEqualTo(6000);
    }

    @Test
    void aBlockUnderTwentyFiveMinutesEarnsPointsButIsNotCountedAsABlock() throws Exception {
        UUID id = UUID.fromString(api.register().id());
        totals.add(id, 5, 300, today(), Instant.now()); // first row: insert
        assertThat(totals.total(id)).isEqualTo(new PointTotalsRepository.Totals(5, 0, 300));

        totals.add(id, 24, 1440, today(), Instant.now()); // then the update path, just under the limit
        totals.add(id, 25, 1500, today(), Instant.now());

        assertThat(totals.total(id)).isEqualTo(new PointTotalsRepository.Totals(54, 1, 3240));
        assertThat(totals.inPeriod(id, PointPeriod.DAY, today())).isEqualTo(new PointTotalsRepository.Totals(54, 1, 3240));
    }

    @Test
    void weeklyLeaderboardRanksTiesTogetherAndShowsMine() throws Exception {
        AccountApi.Account a = api.register();
        AccountApi.Account b = api.register();
        AccountApi.Account c = api.register();
        for (AccountApi.Account x : List.of(a, b)) {
            totals.add(UUID.fromString(x.id()), 900_000_300, 60, today(), Instant.now());
        }
        totals.add(UUID.fromString(c.id()), 900_000_100, 60, today(), Instant.now());

        JsonNode top = read(api.send(get("/api/v1/leaderboard?period=week&size=3"), c.accessToken(), null));
        assertThat(top.get("period").asText()).isEqualTo("WEEK");
        assertThat(top.get("periodStart").asText()).isEqualTo(PointPeriod.WEEK.start(today()).toString());
        assertThat(top.get("items")).hasSize(3);
        assertThat(top.get("items").get(0).get("rank").asLong()).isEqualTo(1);
        assertThat(top.get("items").get(1).get("rank").asLong()).isEqualTo(1);
        assertThat(top.get("items").get(2).get("userId").asText()).isEqualTo(c.id());
        assertThat(top.get("items").get(2).get("rank").asLong()).isEqualTo(3);
        assertThat(top.get("items").get(2).get("me").asBoolean()).isTrue();
        assertThat(top.get("items").get(0).get("username").asText()).isIn(a.username(), b.username());
        assertThat(top.get("mine").get("rank").asLong()).isEqualTo(3);

        // The second of the tie, alone on page 1: its rank is counted, not taken from the position.
        JsonNode second = read(api.send(get("/api/v1/leaderboard?period=WEEK&size=1&page=1"), c.accessToken(), null));
        assertThat(second.get("items").get(0).get("rank").asLong()).isEqualTo(1);
        assertThat(second.get("mine").get("rank").asLong()).isEqualTo(3);
    }

    @Test
    void someoneWithoutPointsHasNoLineAndUnknownPeriodIs400() throws Exception {
        AccountApi.Account nobody = api.register();

        JsonNode res = read(api.send(get("/api/v1/leaderboard?period=all"), nobody.accessToken(), null));
        assertThat(res.get("period").asText()).isEqualTo("ALL");
        assertThat(res.get("mine").isNull()).isTrue();
        assertThat(res.get("periodStart").isNull()).isTrue();

        assertThat(api.send(get("/api/v1/leaderboard?period=year"), nobody.accessToken(), null).getStatus())
                .isEqualTo(400);
        assertThat(api.send(get("/api/v1/leaderboard"), null, null).getStatus()).isEqualTo(401);
    }

    @Test
    void deletedAccountsNeitherShowNorPushOthersDown() throws Exception {
        AccountApi.Account gone = api.register();
        AccountApi.Account live = api.register();
        UUID goneId = UUID.fromString(gone.id());
        // Above everything else in the shared database, so it would be first if it were counted.
        totals.add(goneId, 990_000_000, 60, today(), Instant.now());
        totals.add(UUID.fromString(live.id()), 980_000_000, 60, today(), Instant.now());
        jdbc.update("update users set deleted_at = now() where id = ?", goneId);

        for (String period : List.of("day", "all")) {
            JsonNode res = read(api.send(get("/api/v1/leaderboard?period=" + period + "&size=5"), live.accessToken(),
                    null));
            assertThat(res.get("items").get(0).get("userId").asText()).as(period).isEqualTo(live.id());
            res.get("items").forEach(item -> assertThat(item.get("userId").asText()).as(period).isNotEqualTo(gone.id()));
            assertThat(res.get("mine").get("rank").asLong()).as(period).isEqualTo(1);
        }
        assertThat(totals.find(PointPeriod.DAY, today(), goneId)).isEmpty();
        assertThat(totals.find(null, null, goneId)).isEmpty();
    }

    @Test
    void aPageIsReadFromTheRankIndexWithoutSorting() {
        // One connection: the planner setting must apply to the explain. Sequential scans are switched off because
        // a tiny test table would otherwise be read whole, which says nothing about a big one.
        String plan = jdbc.execute((java.sql.Connection connection) -> {
            try (var statement = connection.createStatement()) {
                statement.execute("set enable_seqscan = off");
                StringBuilder out = new StringBuilder();
                try (var rs = statement.executeQuery("""
                        explain select user_id from point_period_totals
                        where period = 'WEEK' and period_start = current_date
                        order by points desc, user_id limit 20
                        """)) {
                    while (rs.next()) {
                        out.append(rs.getString(1)).append('\n');
                    }
                }
                statement.execute("reset enable_seqscan");
                return out.toString();
            }
        });
        assertThat(plan).contains("point_period_totals_rank_idx").doesNotContain("Sort");
    }
}
