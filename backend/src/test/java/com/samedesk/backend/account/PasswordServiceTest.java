package com.samedesk.backend.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.auth.AuthResponse;
import com.samedesk.backend.auth.AuthService;
import com.samedesk.backend.auth.TokenService;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.ServiceUnavailableException;
import com.samedesk.backend.common.ratelimit.FixedWindowRateLimiter;
import com.samedesk.backend.common.ratelimit.LoginAttemptLimiter;
import com.samedesk.backend.common.ratelimit.RateLimitProperties;
import com.samedesk.backend.mail.MailMessage;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

/** Unit test: repositories, token services and the mailer are mocks. */
class PasswordServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    private final UserRepository users = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final TokenService tokens = mock(TokenService.class);
    private final AuthService auth = mock(AuthService.class);
    private final AccountTokenService links = mock(AccountTokenService.class);
    private final Mailer mailer = mock(Mailer.class);
    private final AccountMails mails = new AccountMails(new Mailer(m -> { }, true, "https://app.example"));
    private final AccountProperties props = new AccountProperties(30, 24, 3, true);
    private final LoginAttemptLimiter attempts = new LoginAttemptLimiter(
            new RateLimitProperties(true, 60, "", 1, Map.of(), 10, 900, 0), new FixedWindowRateLimiter(CLOCK, 900));
    private final PasswordService service = new PasswordService(users, encoder, tokens, auth, links, mailer, mails,
            new AccountMailLimiter(props, CLOCK), attempts, props, CLOCK);

    private final User ada = user("ada@example.com");

    private static User user(String email) {
        User user = new User(email, "ada_l", "hash:old", NOW);
        org.springframework.test.util.ReflectionTestUtils.setField(user, "id", UUID.randomUUID());
        return user;
    }

    @Test
    void forgotSendsAResetLinkToAKnownAddress() {
        when(mailer.enabled()).thenReturn(true);
        when(users.findByEmail("ada@example.com")).thenReturn(Optional.of(ada));
        when(links.issue(ada.getId(), AccountTokenPurpose.PASSWORD_RESET, "ada@example.com", Duration.ofMinutes(30)))
                .thenReturn("raw-token");

        service.forgot(" Ada@Example.com ");

        org.mockito.ArgumentCaptor<MailMessage> mail = org.mockito.ArgumentCaptor.forClass(MailMessage.class);
        verify(mailer).sendAfterCommit(mail.capture());
        assertThat(mail.getValue().to()).isEqualTo("ada@example.com");
        assertThat(mail.getValue().text()).contains("https://app.example/sifre-sifirla#token=raw-token");
    }

    @Test
    void forgotLooksTheSameForAnUnknownAddressAndSendsNothing() {
        when(users.findByEmail(anyString())).thenReturn(Optional.empty());

        service.forgot("nobody@example.com");

        verify(links, never()).issue(any(), any(), any(), any());
        verify(mailer, never()).sendAfterCommit(any());
    }

    @Test
    void forgotStopsMailingOneAddressAfterTheHourlyLimit() {
        when(users.findByEmail("ada@example.com")).thenReturn(Optional.of(ada));
        when(links.issue(any(), any(), any(), any())).thenReturn("t");

        for (int i = 0; i < 5; i++) {
            service.forgot("ada@example.com");
        }

        verify(mailer, org.mockito.Mockito.times(3)).sendAfterCommit(any());
    }

    @Test
    void forgotAnswers503WhenMailIsOff() {
        org.mockito.Mockito.doThrow(new ServiceUnavailableException(Mailer.DISABLED, "off")).when(mailer).requireEnabled();

        assertThatThrownBy(() -> service.forgot("ada@example.com")).isInstanceOf(ServiceUnavailableException.class);
        verify(users, never()).findByEmail(any());
    }

    @Test
    void resetSetsThePasswordAndSignsOutEverywhere() {
        AccountToken link = new AccountToken(ada.getId(), AccountTokenPurpose.PASSWORD_RESET, "h", "ada@example.com",
                NOW.plusSeconds(60), NOW);
        when(links.consume("raw", AccountTokenPurpose.PASSWORD_RESET)).thenReturn(Optional.of(link));
        when(users.findById(ada.getId())).thenReturn(Optional.of(ada));
        when(encoder.encode("new-password")).thenReturn("hash:new");

        service.reset("raw", "new-password");

        assertThat(ada.getPasswordHash()).isEqualTo("hash:new");
        assertThat(ada.isEmailVerified()).as("the link reached the mailbox").isTrue();
        verify(tokens).signOutEverywhere(ada.getId());
        verify(links).useUpOpen(ada.getId(), AccountTokenPurpose.PASSWORD_RESET);
        verify(links).useUpOpen(ada.getId(), AccountTokenPurpose.EMAIL_CHANGE);
        verify(mailer).sendAfterCommit(any());
    }

    @Test
    void resetRefusesAnInvalidTokenOrOneSentToAnOldAddress() {
        when(links.consume("bad", AccountTokenPurpose.PASSWORD_RESET)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.reset("bad", "new-password"))
                .isInstanceOf(BusinessRuleException.class).extracting("code").isEqualTo(PasswordService.TOKEN_INVALID);

        AccountToken old = new AccountToken(ada.getId(), AccountTokenPurpose.PASSWORD_RESET, "h", "old@example.com",
                NOW.plusSeconds(60), NOW);
        when(links.consume("old", AccountTokenPurpose.PASSWORD_RESET)).thenReturn(Optional.of(old));
        when(users.findById(ada.getId())).thenReturn(Optional.of(ada));
        assertThatThrownBy(() -> service.reset("old", "new-password"))
                .isInstanceOf(BusinessRuleException.class).extracting("code").isEqualTo(PasswordService.TOKEN_INVALID);
        verify(tokens, never()).signOutEverywhere(any());
    }

    @Test
    void changeNeedsTheCurrentPasswordAndReturnsNewTokens() {
        when(users.findById(ada.getId())).thenReturn(Optional.of(ada));
        when(encoder.matches("wrong", "hash:old")).thenReturn(false);
        when(encoder.matches("current", "hash:old")).thenReturn(true);
        when(encoder.encode("next-password")).thenReturn("hash:new");
        AuthResponse fresh = AuthResponse.bearer(null, "a", "r", 900);
        when(auth.tokensFor(ada)).thenReturn(fresh);

        assertThatThrownBy(() -> service.change(ada.getId(), "wrong", "next-password"))
                .isInstanceOf(BusinessRuleException.class).extracting("code").isEqualTo(PasswordService.WRONG_PASSWORD);
        verify(tokens, never()).signOutEverywhere(any());

        assertThat(service.change(ada.getId(), "current", "next-password")).isSameAs(fresh);
        assertThat(ada.getPasswordHash()).isEqualTo("hash:new");
        verify(tokens).signOutEverywhere(eq(ada.getId()));
    }

    @Test
    void aNewPasswordRemovesAGoogleAccountWithAnotherAddress() {
        ada.linkGoogle("intruder-sub", "intruder@gmail.com");
        changePassword();

        assertThat(ada.isGoogleLinked()).isFalse();
    }

    @Test
    void aNewPasswordKeepsTheGoogleAccountWithTheSameAddress() {
        ada.linkGoogle("own-sub", "Ada@example.com");
        changePassword();

        assertThat(ada.isGoogleLinked()).isTrue();
    }

    @Test
    void theFirstPasswordOfAGoogleAccountKeepsItsLink() {
        User grace = User.fromGoogle("grace@example.com", "grace", "grace-sub", "grace.other@gmail.com", NOW);
        org.springframework.test.util.ReflectionTestUtils.setField(grace, "id", UUID.randomUUID());
        when(users.findById(grace.getId())).thenReturn(Optional.of(grace));
        when(links.consume("reauth", AccountTokenPurpose.GOOGLE_REAUTH)).thenReturn(Optional.of(new AccountToken(
                grace.getId(), AccountTokenPurpose.GOOGLE_REAUTH, "h", "grace@example.com", NOW.plusSeconds(60), NOW)));
        when(encoder.encode("first-password")).thenReturn("hash:first");

        service.change(grace.getId(), null, "reauth", "first-password");

        assertThat(grace.hasPassword()).isTrue();
        assertThat(grace.isGoogleLinked()).isTrue();
    }

    private void changePassword() {
        when(users.findById(ada.getId())).thenReturn(Optional.of(ada));
        when(encoder.matches("current", "hash:old")).thenReturn(true);
        when(encoder.encode("next-password")).thenReturn("hash:new");
        service.change(ada.getId(), "current", "next-password");
    }

    @Test
    void aTooLongNewPasswordIsRefusedBeforeAnythingElse() {
        assertThatThrownBy(() -> service.reset("raw", "ş".repeat(40)))
                .isInstanceOf(BusinessRuleException.class).extracting("code").isEqualTo("PASSWORD_TOO_LONG");
        verify(links, never()).consume(any(), any());
    }
}
