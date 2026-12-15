package com.samedesk.backend.common.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.ServletException;
import java.io.IOException;
import java.util.Map;
import org.junit.jupiter.api.Test;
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
        RateLimitProperties props =
                new RateLimitProperties(enabled, 60, ipHeader, trustedProxies, Map.of(LOGIN, 2), 0, 900);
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
}
