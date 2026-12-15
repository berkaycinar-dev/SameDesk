package com.samedesk.backend.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.RateLimitedException;
import com.samedesk.backend.mail.MailMessage;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRegisteredEvent;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

class EmailVerificationServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    private final UserRepository users = mock(UserRepository.class);
    private final AccountTokenService links = mock(AccountTokenService.class);
    private final Mailer mailer = mock(Mailer.class);
    private final AccountProperties props = new AccountProperties(30, 24, 3, true);
    private final EmailChangeService emailChange = mock(EmailChangeService.class);
    private final EmailVerificationService service = new EmailVerificationService(users, links, mailer,
            new AccountMails(new Mailer(m -> { }, true, "https://app.example")), new AccountMailLimiter(props, CLOCK),
            props, emailChange, CLOCK);
    private final User ada = new User("ada@example.com", "ada_l", "hash", NOW);

    EmailVerificationServiceTest() {
        ReflectionTestUtils.setField(ada, "id", UUID.randomUUID());
        when(users.findById(ada.getId())).thenReturn(Optional.of(ada));
        when(links.issue(any(), any(), any(), any())).thenReturn("raw-token");
    }

    @Test
    void aNewAccountGetsAVerificationLink() {
        when(mailer.enabled()).thenReturn(true);

        service.onRegistered(new UserRegisteredEvent(ada.getId()));

        verify(links).issue(ada.getId(), AccountTokenPurpose.EMAIL_VERIFY, "ada@example.com", Duration.ofHours(24));
        ArgumentCaptor<MailMessage> mail = ArgumentCaptor.forClass(MailMessage.class);
        verify(mailer).sendAfterCommit(mail.capture());
        assertThat(mail.getValue().text()).contains("https://app.example/eposta-dogrula#token=raw-token");
    }

    @Test
    void noLinkWhenMailIsOff() {
        service.onRegistered(new UserRegisteredEvent(ada.getId()));

        verify(links, never()).issue(any(), any(), any(), any());
    }

    @Test
    void resendRefusesAVerifiedAddressAndTooManyMails() {
        for (int i = 0; i < 3; i++) {
            service.resend(ada.getId());
        }
        assertThatThrownBy(() -> service.resend(ada.getId())).isInstanceOf(RateLimitedException.class);

        ada.markEmailVerified(NOW);
        assertThatThrownBy(() -> service.resend(ada.getId())).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo(EmailVerificationService.ALREADY_VERIFIED);
    }

    @Test
    void verifyMarksTheAddressOnlyWhileItIsStillTheAccountsAddress() {
        when(links.consumeAny("old", java.util.Set.of(AccountTokenPurpose.EMAIL_VERIFY, AccountTokenPurpose.EMAIL_CHANGE))).thenReturn(Optional.of(
                new AccountToken(ada.getId(), AccountTokenPurpose.EMAIL_VERIFY, "h", "old@example.com", NOW, NOW)));
        assertThatThrownBy(() -> service.verify("old")).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo(PasswordService.TOKEN_INVALID);
        assertThat(ada.isEmailVerified()).isFalse();

        when(links.consumeAny("good", java.util.Set.of(AccountTokenPurpose.EMAIL_VERIFY, AccountTokenPurpose.EMAIL_CHANGE))).thenReturn(Optional.of(
                new AccountToken(ada.getId(), AccountTokenPurpose.EMAIL_VERIFY, "h", "ada@example.com", NOW, NOW)));
        service.verify("good");
        assertThat(ada.getEmailVerifiedAt()).isEqualTo(NOW);
    }
}
