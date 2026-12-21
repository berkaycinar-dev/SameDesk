package com.samedesk.backend.common.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.ServletException;
import java.io.IOException;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class AuthRateLimitFilterTest {

    private static final String LOGIN = "/api/v1/auth/login";

    private final FixedWindowRateLimiterTest.MovableClock clock = new FixedWindowRateLimiterTest.MovableClock();

    private AuthRateLimitFilter filter(boolean enabled, String ipHeader) {
        return filter(enabled, ipHeader, 1);
    }

    private AuthRateLimitFilter filter(boolean enabled, String ipHeader, int trustedProxies) {
        return filter(enabled, ipHeader, trustedProxies, 0);
    }

    private AuthRateLimitFilter filter(boolean enabled, String ipHeader, int trustedProxies, int userWrites) {
        RateLimitProperties props =
                new RateLimitProperties(enabled, 60, ipHeader, trustedProxies, Map.of(LOGIN, 2, "/api/v1/rooms/*/join", 2), 0, 900, userWrites);
        return new AuthRateLimitFilter(props, new FixedWindowRateLimiter(clock, 60));
    }

    private static MockHttpServletRequest post(String path, String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setRemoteAddr(remoteAddr);
        return request;
    }

    /** Runs the filter once; a 200 means the request reached the next filter. */
    private static MockHttpServletResponse run(AuthRateLimitFilter filter, MockHttpServletRequest request)
            throws ServletException, IOException {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response;
    }

    @Test
    void blocksThirdLoginFromSameIpWith429ProblemJson() throws Exception {
        AuthRateLimitFilter filter = filter(true, "");
        run(filter, post(LOGIN, "1.1.1.1"));
        run(filter, post(LOGIN, "1.1.1.1"));

        MockHttpServletResponse response = run(filter, post(LOGIN, "1.1.1.1"));

        assertThat(response.getStatus()).isEqualTo(429);
        assertThat(response.getHeader("Retry-After")).isEqualTo("60");
        assertThat(response.getContentType()).startsWith("application/problem+json");
        assertThat(response.getContentAsString()).contains("\"code\":\"RATE_LIMITED\"", "\"status\":429");
    }

    @Test
    void otherIpIsNotBlocked() throws Exception {
        AuthRateLimitFilter filter = filter(true, "");
        run(filter, post(LOGIN, "1.1.1.1"));
        run(filter, post(LOGIN, "1.1.1.1"));

        assertThat(run(filter, post(LOGIN, "2.2.2.2")).getStatus()).isEqualTo(200);
    }

    @Test
    void ignoresUnlistedPathsAndNonPost() throws Exception {
        AuthRateLimitFilter filter = filter(true, "");
        for (int i = 0; i < 5; i++) {
            assertThat(run(filter, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
            MockHttpServletRequest get = new MockHttpServletRequest("GET", LOGIN);
            assertThat(run(filter, get).getStatus()).isEqualTo(200);
        }
    }

    @Test
    void listedReadsAreLimitedPerIpAndCountNoUserWrites() throws Exception {
        String check = "/api/v1/users/username-availability";
        RateLimitProperties props = new RateLimitProperties(true, 60, "", 1, Map.of(LOGIN, 2), 0, 900, 1,
                Map.of(check, 2), 0, 0);
        AuthRateLimitFilter filter = new AuthRateLimitFilter(props, new FixedWindowRateLimiter(clock, 60));
        signIn("reader");
        try {
            for (int i = 0; i < 2; i++) {
                MockHttpServletRequest get = new MockHttpServletRequest("GET", check);
                get.setRemoteAddr("1.1.1.1");
                assertThat(run(filter, get).getStatus()).isEqualTo(200);
            }
            MockHttpServletRequest third = new MockHttpServletRequest("GET", check);
            third.setRemoteAddr("1.1.1.1");
            assertThat(run(filter, third).getStatus()).isEqualTo(429);
            // The reads did not use up the user's write budget (1).
            assertThat(run(filter, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
        } finally {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
        }
    }

    @Test
    void readsOfASignedInUserHaveTheirOwnWiderLimit() throws Exception {
        // rapor 2, 1.8: /leaderboard, /rooms/{id}/race and the other reads were not limited at all
        RateLimitProperties props = new RateLimitProperties(true, 60, "", 1, Map.of(LOGIN, 2), 0, 900, 1,
                Map.of(), 0, 3);
        AuthRateLimitFilter filter = new AuthRateLimitFilter(props, new FixedWindowRateLimiter(clock, 60));
        signIn("reader");
        try {
            for (String path : new String[] {"/api/v1/leaderboard", "/api/v1/rooms/r1/race", "/api/v1/users/me"}) {
                assertThat(run(filter, get(path, "1.1.1." + path.length())).getStatus()).as(path).isEqualTo(200);
            }
            MockHttpServletResponse fourth = run(filter, get("/api/v1/leaderboard", "9.9.9.9"));
            assertThat(fourth.getStatus()).as("another IP does not help").isEqualTo(429);
            assertThat(fourth.getHeader("Retry-After")).isNotBlank();
            // reads and writes are counted apart
            assertThat(run(filter, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
        } finally {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
        }
        // signed out, reads are not counted per user
        for (int i = 0; i < 5; i++) {
            assertThat(run(filter, get("/api/v1/ping", "1.1.1.1")).getStatus()).isEqualTo(200);
        }
    }

    @Test
    void wildcardReadsShareOneCounterSoChangingTheCodeDoesNotReset() throws Exception {
        RateLimitProperties props = new RateLimitProperties(true, 60, "", 1, Map.of(LOGIN, 2), 0, 900, 0,
                Map.of("/api/v1/rooms/invite/*", 2), 0, 0);
        AuthRateLimitFilter filter = new AuthRateLimitFilter(props, new FixedWindowRateLimiter(clock, 60));

        assertThat(run(filter, get("/api/v1/rooms/invite/AAAAAAAA", "1.1.1.1")).getStatus()).isEqualTo(200);
        assertThat(run(filter, get("/api/v1/rooms/invite/BBBBBBBB", "1.1.1.1")).getStatus()).isEqualTo(200);
        MockHttpServletResponse third = run(filter, get("/api/v1/rooms/invite/CCCCCCCC", "1.1.1.1"));

        assertThat(third.getStatus()).isEqualTo(429);
        assertThat(third.getContentAsString()).contains("\"code\":\"RATE_LIMITED\"");
        // another IP has its own count; other reads and deeper paths are not limited
        assertThat(run(filter, get("/api/v1/rooms/invite/CCCCCCCC", "2.2.2.2")).getStatus()).isEqualTo(200);
        for (int i = 0; i < 3; i++) {
            assertThat(run(filter, get("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
            assertThat(run(filter, get("/api/v1/rooms/invite/A/B", "1.1.1.1")).getStatus()).isEqualTo(200);
        }
    }

    private static MockHttpServletRequest get(String path, String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
        request.setRemoteAddr(remoteAddr);
        return request;
    }

    @Test
    void disabledLetsEverythingThrough() throws Exception {
        AuthRateLimitFilter filter = filter(false, "");
        for (int i = 0; i < 5; i++) {
            assertThat(run(filter, post(LOGIN, "1.1.1.1")).getStatus()).isEqualTo(200);
        }
    }

    @Test
    void behindOneProxyUsesLastForwardedAddress() {
        AuthRateLimitFilter filter = filter(true, "X-Forwarded-For", 1);
        MockHttpServletRequest request = post(LOGIN, "10.0.0.1");
        request.addHeader("X-Forwarded-For", " 6.6.6.6 , 203.0.113.7 ");

        assertThat(filter.clientIp(request)).isEqualTo("203.0.113.7");
    }

    @Test
    void behindRenderUsesSecondAddressFromTheRight() {
        // Render: "<client-supplied...>, <caller added by Cloudflare>, <Cloudflare edge added by Render>".
        AuthRateLimitFilter filter = filter(true, "X-Forwarded-For", 2);
        MockHttpServletRequest request = post(LOGIN, "10.21.157.68");
        request.addHeader("X-Forwarded-For", "6.6.6.6, 203.0.113.7, 104.22.17.40");

        assertThat(filter.clientIp(request)).isEqualTo("203.0.113.7");
    }

    @Test
    void fakeForwardedForCannotDodgeTheLimit() throws Exception {
        AuthRateLimitFilter filter = filter(true, "X-Forwarded-For", 2);
        // Every request claims a new address on the left; the proxies append the real caller and the edge.
        for (int i = 1; i <= 2; i++) {
            MockHttpServletRequest request = post(LOGIN, "10.21.157.68");
            request.addHeader("X-Forwarded-For", "198.51.100." + i + ", 203.0.113.7, 104.22.17.40");
            assertThat(run(filter, request).getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest third = post(LOGIN, "10.21.157.68");
        third.addHeader("X-Forwarded-For", "1.2.3.4, 5.6.7.8, 198.51.100.99, 203.0.113.7, 104.22.17.40");
        assertThat(run(filter, third).getStatus()).isEqualTo(429);

        // A different real caller still gets in.
        MockHttpServletRequest other = post(LOGIN, "10.21.157.68");
        other.addHeader("X-Forwarded-For", "203.0.113.8, 104.22.17.40");
        assertThat(run(filter, other).getStatus()).isEqualTo(200);
    }

    @Test
    void forwardedForSplitOverSeveralHeaderLinesIsReadAsOneList() {
        AuthRateLimitFilter filter = filter(true, "X-Forwarded-For", 2);
        MockHttpServletRequest request = post(LOGIN, "10.0.0.1");
        request.addHeader("X-Forwarded-For", "6.6.6.6, 203.0.113.7");
        request.addHeader("X-Forwarded-For", "104.22.17.40");

        assertThat(filter.clientIp(request)).isEqualTo("203.0.113.7");
    }

    @Test
    void headerShorterThanTrustedProxiesFallsBackToPeerAddress() {
        // It did not pass through all trusted proxies, so its only entry may be client-written.
        AuthRateLimitFilter filter = filter(true, "X-Forwarded-For", 2);
        MockHttpServletRequest request = post(LOGIN, "10.0.0.1");
        request.addHeader("X-Forwarded-For", "6.6.6.6");

        assertThat(filter.clientIp(request)).isEqualTo("10.0.0.1");
    }

    @Test
    void behindProxyWithoutHeaderFallsBackToPeerAddress() {
        AuthRateLimitFilter filter = filter(true, "X-Forwarded-For");

        assertThat(filter.clientIp(post(LOGIN, "10.0.0.1"))).isEqualTo("10.0.0.1");
    }

    @Test
    void headerIsIgnoredWhenNotConfigured() {
        AuthRateLimitFilter filter = filter(true, "");
        MockHttpServletRequest request = post(LOGIN, "10.0.0.1");
        request.addHeader("X-Forwarded-For", "203.0.113.7");

        assertThat(filter.clientIp(request)).isEqualTo("10.0.0.1");
    }

    @Test
    void joinByRoomIdSharesOneCounterWhateverTheRoomId() throws Exception {
        AuthRateLimitFilter filter = filter(true, "");
        assertThat(run(filter, post("/api/v1/rooms/" + java.util.UUID.randomUUID() + "/join", "1.1.1.1")).getStatus())
                .isEqualTo(200);
        assertThat(run(filter, post("/api/v1/rooms/" + java.util.UUID.randomUUID() + "/join", "1.1.1.1")).getStatus())
                .isEqualTo(200);

        // A third guess against yet another room is refused: the room id does not reset the count.
        assertThat(run(filter, post("/api/v1/rooms/" + java.util.UUID.randomUUID() + "/join", "1.1.1.1")).getStatus())
                .isEqualTo(429);
        assertThat(run(filter, post("/api/v1/rooms/" + java.util.UUID.randomUUID() + "/join", "2.2.2.2")).getStatus())
                .isEqualTo(200);
    }

    @Test
    void signedInUserWritesAreLimitedAcrossEndpointsAndAddresses() throws Exception {
        AuthRateLimitFilter filter = filter(true, "", 1, 3);
        signIn("user-a");
        try {
            assertThat(run(filter, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
            assertThat(run(filter, new MockHttpServletRequest("PUT", "/api/v1/users/me/avatar")).getStatus()).isEqualTo(200);
            assertThat(run(filter, new MockHttpServletRequest("DELETE", "/api/v1/rooms/x")).getStatus()).isEqualTo(200);

            MockHttpServletResponse blocked = run(filter, post("/api/v1/timer/commands", "9.9.9.9"));
            assertThat(blocked.getStatus()).isEqualTo(429);
            assertThat(blocked.getContentAsString()).contains("\"code\":\"RATE_LIMITED\"");

            // Reads are never counted, even over the limit.
            assertThat(run(filter, new MockHttpServletRequest("GET", "/api/v1/rooms")).getStatus()).isEqualTo(200);

            // Another user has their own count.
            signIn("user-b");
            assertThat(run(filter, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void userLimitIsOffAtZeroAndSkipsAnonymousRequests() throws Exception {
        AuthRateLimitFilter off = filter(true, "", 1, 0);
        signIn("user-c");
        try {
            for (int i = 0; i < 5; i++) {
                assertThat(run(off, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
            }
        } finally {
            SecurityContextHolder.clearContext();
        }
        AuthRateLimitFilter on = filter(true, "", 1, 1);
        for (int i = 0; i < 3; i++) {
            assertThat(run(on, post("/api/v1/rooms", "1.1.1.1")).getStatus()).isEqualTo(200);
        }
    }

    private static void signIn(String userId) {
        Jwt jwt = Jwt.withTokenValue("t").header("alg", "HS256").subject(userId).build();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt, java.util.List.of()));
    }
}
