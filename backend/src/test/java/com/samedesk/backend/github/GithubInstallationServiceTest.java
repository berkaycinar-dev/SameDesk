package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Unit test: is the GitHub App installed on a linked account, kept answers, webhook updates and the room gate. */
class GithubInstallationServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final UUID ME = UUID.randomUUID();
    private static final GithubLink ALICE = new GithubLink(ME, 77, "alice", NOW);

    private final GithubLinkRepository links = mock(GithubLinkRepository.class);
    private final GithubAppClient app = mock(GithubAppClient.class);
    private final GithubTokenRepository tokens = mock(GithubTokenRepository.class);
    private final MovableClock clock = new MovableClock(NOW);

    private GithubInstallationService service(boolean devMode) {
        return new GithubInstallationService(links, tokens, app, GithubTestData.properties(devMode, devMode ? "" : "Iv1.abc"),
                clock);
    }

    @Test
    void installedNotInstalledAndUnknownComeFromGithub() {
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.of(true), Optional.of(false), Optional.empty());
        GithubInstallationService svc = service(false);

        assertThat(svc.refresh(ALICE)).isTrue();
        assertThat(svc.refresh(ALICE)).isFalse();
        assertThat(svc.refresh(ALICE)).isNull();
    }

    @Test
    void theAnswerIsKeptForAShortWhile() {
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.of(false), Optional.of(true));
        GithubInstallationService svc = service(false);

        assertThat(svc.installed(ALICE)).isFalse();
        clock.now = NOW.plus(GithubInstallationService.TTL).minusSeconds(1);
        assertThat(svc.installed(ALICE)).isFalse();
        verify(app, times(1)).installedOnUser("alice");

        clock.now = NOW.plus(GithubInstallationService.TTL).plusSeconds(1);
        assertThat(svc.installed(ALICE)).isTrue();
        verify(app, times(2)).installedOnUser("alice");
    }

    @Test
    void webhooksUpdateTheKeptAnswer() {
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.of(false));
        GithubInstallationService svc = service(false);
        assertThat(svc.installed(ALICE)).isFalse();

        svc.remember(77, true);
        assertThat(svc.installed(ALICE)).isTrue();
        svc.remember(77, false);
        assertThat(svc.installed(ALICE)).isFalse();
        verify(app, times(1)).installedOnUser("alice");

        svc.forget(77);
        assertThat(svc.installed(ALICE)).isFalse();
        verify(app, times(2)).installedOnUser("alice");
    }

    @Test
    void withoutTheAppKeyTheCheckIsSkipped() {
        when(app.configured()).thenReturn(false);

        assertThat(service(false).installed(ALICE)).isNull();
        verify(app, never()).installedOnUser(anyString());
    }

    @Test
    void withoutTheAppSlugNobodyCouldInstallSoTheCheckIsSkipped() {
        when(app.configured()).thenReturn(true);
        GithubProperties noSlug = new GithubProperties("Iv1.abc", "secret", "", "w", "1", "key", "http://x", false,
                new GithubProperties.Commit(5, 5, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6));

        assertThat(new GithubInstallationService(links, tokens, app, noSlug, clock).installed(ALICE)).isNull();
        verify(app, never()).installedOnUser(anyString());
    }

    @Test
    void theDevStandInAccountIsInstalled() {
        GithubLink dev = new GithubLink(ME, GithubLinkService.devGithubId(ME), "dev-ayse", NOW);

        assertThat(service(true).installed(dev)).isTrue();
        verifyNoInteractions(app);
    }

    @Test
    void theGateRefusesOnlyAKnownMissingInstallation() {
        when(links.findById(ME)).thenReturn(Optional.of(ALICE));
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.of(false));
        GithubInstallationService svc = service(false);

        assertThatThrownBy(() -> svc.requireCreditable(ME))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_APP_NOT_INSTALLED"));

        svc.remember(77, true);
        assertThatCode(() -> svc.requireCreditable(ME)).doesNotThrowAnyException();
    }

    @Test
    void theGateLetsInSomeoneWhosePushesCanBeCreditedLate() {
        // the App is on their organization, not on their own account: their user token reads their events
        when(links.findById(ME)).thenReturn(Optional.of(ALICE));
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.of(false));
        when(tokens.existsById(ME)).thenReturn(true);
        GithubInstallationService svc = service(false);

        assertThat(svc.lateCredit(ALICE)).isTrue();
        assertThatCode(() -> svc.requireCreditable(ME)).doesNotThrowAnyException();
        verify(app, never()).installedOnUser(anyString()); // no need to ask GitHub
    }

    @Test
    void lateCreditIsOffWithoutRealLinking() {
        when(tokens.existsById(ME)).thenReturn(true);

        assertThat(service(true).lateCredit(ALICE)).isFalse(); // dev mode: no client id, no user tokens
    }

    @Test
    void theGateLetsAnUnknownInstallationIn() {
        when(links.findById(ME)).thenReturn(Optional.of(ALICE));
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.empty());

        assertThatCode(() -> service(false).requireCreditable(ME)).doesNotThrowAnyException();
    }

    @Test
    void theGateLeavesNotLinkedToTheCaller() {
        when(links.findById(ME)).thenReturn(Optional.empty());

        assertThatCode(() -> service(false).requireCreditable(ME)).doesNotThrowAnyException();
        verifyNoInteractions(app);
    }

    /** A clock the test moves. */
    private static final class MovableClock extends Clock {
        Instant now;

        MovableClock(Instant now) {
            this.now = now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
