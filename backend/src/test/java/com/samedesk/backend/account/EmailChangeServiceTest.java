package com.samedesk.backend.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.mail.MailMessage;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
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

class EmailChangeServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    private final UserRepository users = mock(UserRepository.class);
    private final PasswordService passwords = mock(PasswordService.class);
    private final AccountTokenService links = mock(AccountTokenService.class);
    private final Mailer mailer = mock(Mailer.class);
    private final AccountProperties props = new AccountProperties(30, 24, 3, true);
    private final EmailChangeService service = new EmailChangeService(users, passwords, links, mailer,
            new AccountMails(new Mailer(m -> { }, true, "https://app.example")), new AccountMailLimiter(props, CLOCK),
            props, CLOCK);
    private final User ada = new User("ada@example.com", "ada_l", "hash", NOW);

    EmailChangeServiceTest() {
        ReflectionTestUtils.setField(ada, "id", UUID.randomUUID());
        when(users.findById(ada.getId())).thenReturn(Optional.of(ada));
    }

    @Test
    void requestMailsTheNewAddressAndWarnsTheOldOne() {
        when(links.issue(ada.getId(), AccountTokenPurpose.EMAIL_CHANGE, "new@example.com", Duration.ofHours(24)))
                .thenReturn("raw");

        service.request(ada.getId(), " New@Example.com", "pw");

        ArgumentCaptor<MailMessage> mails = ArgumentCaptor.forClass(MailMessage.class);
        verify(mailer, times(2)).sendAfterCommit(mails.capture());
        assertThat(mails.getAllValues()).extracting(MailMessage::to).containsExactly("new@example.com", "ada@example.com");
        assertThat(mails.getAllValues().getFirst().text()).contains("/eposta-dogrula#token=raw");
        assertThat(ada.getEmail()).as("nothing changes before the link is opened").isEqualTo("ada@example.com");
    }

    @Test
    void requestNeedsThePasswordAndAFreeNewAddress() {
        doThrow(new BusinessRuleException(PasswordService.WRONG_PASSWORD, "wrong")).when(passwords).requireProof(ada, "bad", null);
        assertThatThrownBy(() -> service.request(ada.getId(), "new@example.com", "bad"))
                .extracting("code").isEqualTo(PasswordService.WRONG_PASSWORD);

        assertThatThrownBy(() -> service.request(ada.getId(), "ADA@example.com", "pw"))
                .extracting("code").isEqualTo(EmailChangeService.EMAIL_UNCHANGED);

        verify(links, never()).issue(any(), any(), any(), any());
    }

    @Test
    void requestToARegisteredAddressLooksTheSameButOnlyWarnsItsOwner() {
        when(users.existsByEmail("taken@example.com")).thenReturn(true);

        service.request(ada.getId(), "taken@example.com", "pw"); // no 409 EMAIL_TAKEN: it would list addresses

        verify(links, never()).issue(any(), any(), any(), any());
        ArgumentCaptor<MailMessage> mails = ArgumentCaptor.forClass(MailMessage.class);
        verify(mailer, times(2)).sendAfterCommit(mails.capture());
        assertThat(mails.getAllValues()).extracting(MailMessage::to)
                .containsExactly("taken@example.com", "ada@example.com");
        assertThat(mails.getAllValues().getFirst().text()).doesNotContain("#token=").contains("zaten bir hesap var");
    }

    @Test
    void registeredAndFreeAddressesMeetTheSameMailLimit() {
        when(users.existsByEmail("taken@example.com")).thenReturn(true);
        for (int i = 0; i < 3; i++) {
            service.request(ada.getId(), "taken@example.com", "pw");
        }
        assertThatThrownBy(() -> service.request(ada.getId(), "taken@example.com", "pw"))
                .isInstanceOf(com.samedesk.backend.common.error.RateLimitedException.class);
    }

    @Test
    void confirmMakesTheNewAddressTheVerifiedEmail() {
        AccountToken link = new AccountToken(ada.getId(), AccountTokenPurpose.EMAIL_CHANGE, "h", "new@example.com", NOW, NOW);

        service.confirm(link);

        assertThat(ada.getEmail()).isEqualTo("new@example.com");
        assertThat(ada.getEmailVerifiedAt()).isEqualTo(NOW);
        verify(links).useUpOpen(ada.getId(), AccountTokenPurpose.PASSWORD_RESET);
        ArgumentCaptor<MailMessage> notice = ArgumentCaptor.forClass(MailMessage.class);
        verify(mailer).sendAfterCommit(notice.capture());
        assertThat(notice.getValue().to()).isEqualTo("ada@example.com");
    }

    @Test
    void confirmRefusesAnAddressRegisteredMeanwhile() {
        when(users.existsByEmail("new@example.com")).thenReturn(true);
        AccountToken link = new AccountToken(ada.getId(), AccountTokenPurpose.EMAIL_CHANGE, "h", "new@example.com", NOW, NOW);

        assertThatThrownBy(() -> service.confirm(link)).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo(EmailChangeService.EMAIL_TAKEN);
        assertThat(ada.getEmail()).isEqualTo("ada@example.com");
    }
}
