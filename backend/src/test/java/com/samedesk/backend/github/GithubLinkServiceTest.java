package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.samedesk.backend.auth.JwtProperties;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.github.CommitRules.Outcome;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.mockito.ArgumentCaptor;

/** Unit test: linking in dev and real mode. Repositories and the GitHub client are mocks. */
class GithubLinkServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final UUID ME = UUID.randomUUID();
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    private final GithubLinkRepository links = mock(GithubLinkRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final GithubOAuthClient github = mock(GithubOAuthClient.class);
    private final CommitCreditService commits = mock(CommitCreditService.class);
    private final GithubAppClient app = mock(GithubAppClient.class);
    private final GithubTokenRepository tokens = mock(GithubTokenRepository.class);
    private final GithubTokenService tokenService = mock(GithubTokenService.class);
    private final com.samedesk.backend.account.EmailVerificationGate verifiedEmail =
            mock(com.samedesk.backend.account.EmailVerificationGate.class);
    private final GithubLinkState states =
            new GithubLinkState(new JwtProperties("test-secret-0123456789abcdef0123456789", "t", 900, 14, "", 10), CLOCK);

    private GithubLinkService service(boolean devMode, String clientId) {
        when(links.save(any(GithubLink.class))).thenAnswer(inv -> inv.getArgument(0));
        GithubProperties properties = GithubTestData.properties(devMode, clientId);
        return new GithubLinkService(links, users, github, states, commits, properties,
                new GithubInstallationService(links, tokens, app, properties, CLOCK), tokenService, CLOCK,
                new TransactionTemplate(mock(PlatformTransactionManager.class)), verifiedEmail);
    }

    @Test
    void realModeSendsTheBrowserToGithubWithASignedState() {
        String url = service(false, "Iv1.abc").authorize(ME).url();

        assertThat(url).startsWith("https://github.com/login/oauth/authorize?client_id=Iv1.abc")
                .contains("redirect_uri=http%3A%2F%2Flocalhost%3A5173%2Fgithub-baglandi").contains("&state=");
    }

    @Test
    void devModeSendsTheBrowserStraightBack() {
        assertThat(service(true, "").authorize(ME).url())
                .startsWith("http://localhost:5173/github-baglandi?code=dev&state=");
    }

    @Test
    void neitherConfiguredIsRefused() {
        assertThatThrownBy(() -> service(false, "").authorize(ME))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_NOT_CONFIGURED"));
    }

    @Test
    void statusSaysWhetherLinkingIsSetUp() {
        when(links.findById(ME)).thenReturn(Optional.empty());

        assertThat(service(false, "").status(ME).configured()).isFalse();
        assertThat(service(true, "").status(ME).configured()).isTrue();
        assertThat(service(false, "Iv1.abc").status(ME).configured()).isTrue();
    }

    @Test
    void devLinkMakesAStableStandInAccount() {
        GithubLinkService svc = service(true, "");
        when(users.findById(ME)).thenReturn(Optional.of(new User("a@b.c", "ayse", "x", NOW)));

        GithubStatusResponse res = svc.link(ME, new GithubLinkRequest("dev", states.issue(ME)));

        assertThat(res.linked()).isTrue();
        assertThat(res.login()).isEqualTo("dev-ayse");
        assertThat(res.devMode()).isTrue();
        ArgumentCaptor<GithubLink> saved = ArgumentCaptor.forClass(GithubLink.class);
        verify(links).save(saved.capture());
        assertThat(saved.getValue().getGithubUserId()).isEqualTo(GithubLinkService.devGithubId(ME)).isNegative();
        verifyNoInteractions(github);
    }

    @Test
    void longLoginsAreClipped() {
        assertThat(GithubLinkService.clipLogin("dev-" + "x".repeat(60))).hasSize(39);
    }

    @Test
    void realLinkExchangesTheCode() {
        GithubLinkService svc = service(false, "Iv1.abc");
        when(github.exchange("c0de")).thenReturn(new GithubOAuthClient.GithubAccount(77, "alice"));

        GithubStatusResponse res = svc.link(ME, new GithubLinkRequest("c0de", states.issue(ME)));

        assertThat(res.login()).isEqualTo("alice");
        assertThat(res.installUrl()).isEqualTo("https://github.com/apps/samedesk-test/installations/new");
    }

    @Test
    void realLinkKeepsTheUserTokenForLateCredit() {
        GithubLinkService svc = service(false, "Iv1.abc");
        GithubOAuthClient.UserToken token = new GithubOAuthClient.UserToken("ghu_x", NOW.plusSeconds(28_800),
                "ghr_x", NOW.plusSeconds(15_897_600));
        when(github.exchange("c0de")).thenReturn(new GithubOAuthClient.GithubAccount(77, "alice", token));
        when(tokens.existsById(ME)).thenReturn(true);

        GithubStatusResponse res = svc.link(ME, new GithubLinkRequest("c0de", states.issue(ME)));

        verify(tokenService).save(ME, token);
        assertThat(res.lateCredit()).isTrue();
    }

    @Test
    void devLinkKeepsNoToken() {
        GithubLinkService svc = service(true, "");
        when(users.findById(ME)).thenReturn(Optional.of(new User("a@b.c", "ayse", "x", NOW)));

        GithubStatusResponse res = svc.link(ME, new GithubLinkRequest("dev", states.issue(ME)));

        verifyNoInteractions(tokenService);
        assertThat(res.lateCredit()).isFalse();
    }

    @Test
    void aGithubAccountOfSomeoneElseCannotBeLinked() {
        GithubLinkService svc = service(false, "Iv1.abc");
        when(github.exchange("c0de")).thenReturn(new GithubOAuthClient.GithubAccount(77, "alice"));
        when(links.findByGithubUserId(77)).thenReturn(Optional.of(new GithubLink(UUID.randomUUID(), 77, "alice", NOW)));

        assertThatThrownBy(() -> svc.link(ME, new GithubLinkRequest("c0de", states.issue(ME))))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_ALREADY_LINKED"));
        verify(links, never()).save(any());
    }

    @Test
    void aStateOfAnotherUserIsRefusedBeforeTalkingToGithub() {
        GithubLinkService svc = service(false, "Iv1.abc");

        assertThatThrownBy(() -> svc.link(ME, new GithubLinkRequest("c0de", states.issue(UUID.randomUUID()))))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo("GITHUB_STATE_INVALID"));
        verifyNoInteractions(github);
    }

    @Test
    void statusAsksGithubWhetherTheAppIsInstalled() {
        when(links.findById(ME)).thenReturn(Optional.of(new GithubLink(ME, 77, "alice", NOW)));
        when(app.configured()).thenReturn(true);
        when(app.installedOnUser("alice")).thenReturn(Optional.of(false), Optional.of(true));
        GithubLinkService svc = service(false, "Iv1.abc");

        assertThat(svc.status(ME).installed()).isFalse();
        // asked again every time: the user may have just installed
        assertThat(svc.status(ME).installed()).isTrue();
    }

    @Test
    void statusSaysUnknownWithoutTheAppKeyAndNullWhenNotLinked() {
        when(links.findById(ME)).thenReturn(Optional.of(new GithubLink(ME, 77, "alice", NOW)));
        when(app.configured()).thenReturn(false);

        assertThat(service(false, "Iv1.abc").status(ME).installed()).isNull();
        when(links.findById(ME)).thenReturn(Optional.empty());
        assertThat(service(false, "Iv1.abc").status(ME).installed()).isNull();
        verify(app, never()).installedOnUser(anyString());
    }

    @Test
    void theDevStandInAccountCountsAsInstalled() {
        GithubLinkService svc = service(true, "");
        when(users.findById(ME)).thenReturn(Optional.of(new User("a@b.c", "ayse", "x", NOW)));

        assertThat(svc.link(ME, new GithubLinkRequest("dev", states.issue(ME))).installed()).isTrue();
        verifyNoInteractions(app);
    }

    @Test
    void devPushIsOnlyThereInDevMode() {
        assertThatThrownBy(() -> service(false, "Iv1.abc").devPush(ME)).isInstanceOf(NotFoundException.class);
    }

    @Test
    void devPushCreditsARandomCommit() {
        GithubLinkService svc = service(true, "");
        UUID room = UUID.randomUUID();
        when(links.existsById(ME)).thenReturn(true);
        when(commits.credit(eq(ME), anyString(), anyString()))
                .thenReturn(new CommitCreditService.Result(Outcome.CREDITED, room, 5));

        DevPushResponse res = svc.devPush(ME);

        assertThat(res.outcome()).isEqualTo(Outcome.CREDITED);
        assertThat(res.points()).isEqualTo(5);
        ArgumentCaptor<String> sha = ArgumentCaptor.forClass(String.class);
        verify(commits).credit(eq(ME), sha.capture(), anyString());
        assertThat(sha.getValue()).matches("[0-9a-f]{40}");
    }

    @Test
    void devPushWithoutALinkSaysSo() {
        assertThat(service(true, "").devPush(ME).outcome()).isEqualTo(Outcome.NOT_LINKED);
        verifyNoInteractions(commits);
    }

    @Test
    void revokingTheGithubAuthorizationNeverFailsTheCaller() {
        GithubLinkService service = service(false, "client-id");
        org.mockito.Mockito.doThrow(new GithubOAuthClient.GithubUnavailableException("down"))
                .when(github).revokeGrant("user-token");

        org.assertj.core.api.Assertions.assertThatCode(() -> service.revokeGrant(UUID.randomUUID(), "user-token"))
                .doesNotThrowAnyException();
        org.mockito.Mockito.verify(github).revokeGrant("user-token");
    }

    @Test
    void unlinkRemovesTheLinkAndRevokesTheGrantOnGithub() {
        GithubLinkService service = service(false, "client-id");
        GithubLink link = new GithubLink(ME, 42L, "ayse", NOW);
        when(links.existsById(ME)).thenReturn(true);
        when(links.findById(ME)).thenReturn(Optional.of(link));
        when(tokenService.accessToken(ME)).thenReturn(Optional.of("user-token"));

        service.unlink(ME);

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(tokenService, links, github);
        order.verify(tokenService).accessToken(ME); // read before the link (and its token) is gone
        order.verify(links).delete(link);
        order.verify(github).revokeGrant("user-token");
    }

    @Test
    void unlinkGoesThroughWhenGithubRefusesTheRevocation() {
        GithubLinkService service = service(false, "client-id");
        GithubLink link = new GithubLink(ME, 42L, "ayse", NOW);
        when(links.existsById(ME)).thenReturn(true);
        when(links.findById(ME)).thenReturn(Optional.of(link));
        when(tokenService.accessToken(ME)).thenReturn(Optional.of("user-token"));
        org.mockito.Mockito.doThrow(new GithubOAuthClient.GithubUnavailableException("down"))
                .when(github).revokeGrant("user-token");

        org.assertj.core.api.Assertions.assertThatCode(() -> service.unlink(ME)).doesNotThrowAnyException();
        verify(links).delete(link);
    }

    @Test
    void unlinkWithoutATokenOnlyRemovesTheLink() {
        GithubLinkService service = service(true, "");
        GithubLink link = new GithubLink(ME, -1L, "dev-ayse", NOW);
        when(links.findById(ME)).thenReturn(Optional.of(link));

        service.unlink(ME);

        verify(links).delete(link);
        verifyNoInteractions(github);
    }

    @Test
    void noTokenForRevocationWithoutALink() {
        UUID userId = UUID.randomUUID();
        when(links.existsById(userId)).thenReturn(false);

        assertThat(service(false, "client-id").tokenForRevocation(userId)).isEmpty();
        org.mockito.Mockito.verify(tokenService, org.mockito.Mockito.never()).accessToken(userId);
    }
}
