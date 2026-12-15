package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.auth.JwtProperties;
import com.samedesk.backend.common.error.BusinessRuleException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Unit test: the signed OAuth state. */
class GithubLinkStateTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final UUID ME = UUID.randomUUID();
    private static final JwtProperties JWT = new JwtProperties("test-secret-0123456789abcdef0123456789", "t", 900, 14, "", 10);

    private final GithubLinkState states = new GithubLinkState(JWT, Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void aFreshStateOfTheSameUserIsAccepted() {
        String state = states.issue(ME);

        assertThatCode(() -> states.verify(state, ME)).doesNotThrowAnyException();
    }

    @Test
    void anotherUsersStateIsRefused() {
        String state = states.issue(ME);

        assertInvalid(() -> states.verify(state, UUID.randomUUID()));
    }

    @Test
    void anExpiredStateIsRefused() {
        String state = states.issue(ME);
        GithubLinkState later = new GithubLinkState(JWT, Clock.fixed(NOW.plusSeconds(11 * 60), ZoneOffset.UTC));

        assertInvalid(() -> later.verify(state, ME));
    }

    @Test
    void aChangedOrForeignStateIsRefused() {
        String state = states.issue(ME);
        GithubLinkState otherKey = new GithubLinkState(
                new JwtProperties("another-secret-0123456789abcdef012345", "t", 900, 14, "", 10), Clock.fixed(NOW, ZoneOffset.UTC));

        assertInvalid(() -> otherKey.verify(state, ME));
        assertInvalid(() -> states.verify(state.substring(1), ME));
        assertInvalid(() -> states.verify("nonsense", ME));
        assertInvalid(() -> states.verify(null, ME));
    }

    private static void assertInvalid(org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOfSatisfying(BusinessRuleException.class,
                e -> org.assertj.core.api.Assertions.assertThat(e.getCode()).isEqualTo("GITHUB_STATE_INVALID"));
    }
}
