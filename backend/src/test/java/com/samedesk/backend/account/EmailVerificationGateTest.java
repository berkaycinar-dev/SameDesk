package com.samedesk.backend.account;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class EmailVerificationGateTest {

    private final UserRepository users = mock(UserRepository.class);
    private final UUID userId = UUID.randomUUID();
    private final User user = new User("ada@example.com", "ada_l", "hash", Instant.EPOCH);

    EmailVerificationGateTest() {
        when(users.findById(userId)).thenReturn(Optional.of(user));
    }

    private EmailVerificationGate gate(boolean mailOn, boolean required) {
        return new EmailVerificationGate(users, new Mailer(m -> { }, mailOn, "http://x"),
                new AccountProperties(30, 24, 3, required));
    }

    @Test
    void anUnverifiedAddressIsStoppedWhileMailIsOn() {
        assertThatThrownBy(() -> gate(true, true).requireVerified(userId)).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo(EmailVerificationGate.NOT_VERIFIED);

        user.markEmailVerified(Instant.EPOCH);
        assertThatCode(() -> gate(true, true).requireVerified(userId)).doesNotThrowAnyException();
    }

    @Test
    void nothingIsBlockedWhenMailIsOffOrTheRuleIsOff() {
        assertThatCode(() -> gate(false, true).requireVerified(userId)).doesNotThrowAnyException();
        assertThatCode(() -> gate(true, false).requireVerified(userId)).doesNotThrowAnyException();
    }
}
