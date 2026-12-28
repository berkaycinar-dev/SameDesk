package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** GET /rooms for the public list: paging headers, name search, free-seat, race and theme filters, popularity order. */
@EnabledIfDockerAvailable
class RoomSearchIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void searchFiltersAndOrdersThePublicList() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account owner = api.register();
        AccountApi.Account second = api.register();
        String tag = "zq" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);

        String race = createRoom(api, owner, tag + " yaris", 2, true);
        String quiet = createRoom(api, owner, tag + " sessiz", 2, false);
        String wide = createRoom(api, owner, tag + " genis", 8, false);

        // race room: both seats taken, wide room: one person inside, quiet room: empty.
        assertThat(api.send(post("/api/v1/rooms/" + race + "/sessions"), owner.accessToken(), null).getStatus())
                .isEqualTo(200);
        assertThat(api.send(post("/api/v1/rooms/" + race + "/sessions"), second.accessToken(), null).getStatus())
                .isEqualTo(200);
        // One open visit per person (V14): a third person is needed for the wide room.
        AccountApi.Account third = api.register();
        assertThat(api.send(post("/api/v1/rooms/" + wide + "/sessions"), third.accessToken(), null).getStatus())
                .isEqualTo(200);

        // Name search, any case, newest first by default.
        assertThat(ids(list(owner, "q=" + tag.toUpperCase()))).containsExactly(wide, quiet, race);
        assertThat(ids(list(owner, "q=" + tag + "%20SESSIZZ"))).isEmpty();
        assertThat(ids(list(owner, "q=" + tag + "%20sessiz"))).containsExactly(quiet);
        // % and _ are plain characters, not wildcards.
        assertThat(ids(list(owner, "q=%25"))).isEmpty();
        assertThat(ids(list(owner, "q=" + tag + "_"))).isEmpty();

        // Free seat and race filters.
        assertThat(ids(list(owner, "q=" + tag + "&available=true"))).containsExactly(wide, quiet);
        assertThat(ids(list(owner, "q=" + tag + "&race=true"))).containsExactly(race);
        assertThat(ids(list(owner, "q=" + tag + "&race=false"))).containsExactly(wide, quiet);
        assertThat(ids(list(owner, "q=" + tag + "&race=false&available=true"))).containsExactly(wide, quiet);

        // Most people inside first.
        assertThat(ids(list(owner, "q=" + tag + "&sort=POPULAR"))).containsExactly(race, wide, quiet);

        // Paging: the body is an array, the position is in the headers, pages do not overlap.
        MockHttpServletResponse first = list(owner, "q=" + tag + "&size=2&page=0");
        MockHttpServletResponse next = list(owner, "q=" + tag + "&size=2&page=1");
        assertThat(first.getHeader("X-Total-Count")).isEqualTo("3");
        assertThat(first.getHeader("X-Page")).isEqualTo("0");
        assertThat(first.getHeader("X-Page-Size")).isEqualTo("2");
        assertThat(next.getHeader("X-Page")).isEqualTo("1");
        assertThat(ids(first)).containsExactly(wide, quiet);
        assertThat(ids(next)).containsExactly(race);

        // Without any search the plain list still works and counts at least these rooms.
        MockHttpServletResponse plain = api.send(get("/api/v1/rooms"), owner.accessToken(), null);
        assertThat(plain.getStatus()).isEqualTo(200);
        assertThat(plain.getContentAsString()).startsWith("[");
        assertThat(Long.parseLong(plain.getHeader("X-Total-Count"))).isGreaterThanOrEqualTo(3);
    }

    @Test
    void theThemeFilterKeepsTotalsAndPagesRight() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account owner = api.register();
        String tag = "th" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);

        String first = createThemedRoom(api, owner, tag + " bir", "cabin");
        String other = createThemedRoom(api, owner, tag + " iki", "office");
        String last = createThemedRoom(api, owner, tag + " uc", "cabin");

        assertThat(ids(list(owner, "q=" + tag + "&theme=cabin"))).containsExactly(last, first);
        assertThat(ids(list(owner, "q=" + tag + "&theme=office&sort=POPULAR"))).containsExactly(other);
        assertThat(ids(list(owner, "q=" + tag + "&theme=nope"))).isEmpty();

        MockHttpServletResponse page = list(owner, "q=" + tag + "&theme=cabin&size=1&page=1");
        assertThat(page.getHeader("X-Total-Count")).isEqualTo("2");
        assertThat(ids(page)).containsExactly(first);

        // The theme alone (no name search) also filters.
        assertThat(ids(list(owner, "theme=office"))).contains(other).doesNotContain(first, last);
    }

    private String createThemedRoom(AccountApi api, AccountApi.Account owner, String name, String theme)
            throws Exception {
        MockHttpServletResponse res = api.send(post("/api/v1/rooms"), owner.accessToken(),
                "{\"name\":\"" + name + "\",\"visibility\":\"PUBLIC\",\"maxMembers\":4,\"theme\":\""
                        + theme + "\"}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(201);
        return AccountApi.field(res, "id");
    }

    private String createRoom(AccountApi api, AccountApi.Account owner, String name, int max, boolean race)
            throws Exception {
        MockHttpServletResponse res = api.send(post("/api/v1/rooms"), owner.accessToken(),
                "{\"name\":\"" + name + "\",\"visibility\":\"PUBLIC\",\"maxMembers\":" + max
                        + ",\"raceEnabled\":" + race + "}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(201);
        return AccountApi.field(res, "id");
    }

    private MockHttpServletResponse list(AccountApi.Account user, String query) throws Exception {
        // query is "name=value&..." written URL-encoded; the values are decoded here and sent as parameters.
        var request = get("/api/v1/rooms").param("scope", "PUBLIC");
        for (String pair : query.split("&")) {
            String[] kv = pair.split("=", 2);
            request.param(kv[0], java.net.URLDecoder.decode(kv[1], java.nio.charset.StandardCharsets.UTF_8));
        }
        MockHttpServletResponse res = new AccountApi(mvc).send(request, user.accessToken(), null);
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return res;
    }

    private static List<String> ids(MockHttpServletResponse res) throws Exception {
        List<String> found = new ArrayList<>();
        Matcher m = Pattern.compile("\"id\":\"([0-9a-f-]{36})\"").matcher(res.getContentAsString());
        while (m.find()) {
            found.add(m.group(1));
        }
        return found;
    }
}
