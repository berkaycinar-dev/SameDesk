package com.samedesk.backend.google;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.account.AccountTokenService;
import com.samedesk.backend.account.PasswordService;
import com.samedesk.backend.auth.AuthResponse;
import com.samedesk.backend.auth.AuthService;
import com.samedesk.backend.auth.SignupSources;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import com.samedesk.backend.user.UsernameRules;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Report 2, 3.3: Google user names follow UsernameRules and a lost sign-up race is retried, not a 409. And when an
 * account with the address is linked by itself.
 */
class GoogleSignInServiceTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-21T10:00:00Z"), ZoneOffset.UTC);

    private final GoogleProperties properties = mock(GoogleProperties.class);
    private final GoogleAuthRequests requests = mock(GoogleAuthRequests.class);
    private final GoogleOidcClient client = mock(GoogleOidcClient.class);
    private final GoogleIdTokenVerifier verifier = mock(GoogleIdTokenVerifier.class);
    private final UserRepository users = mock(UserRepository.class);
    private final AuthService auth = mock(AuthService.class);
    private final PlatformTransactionManager tm = mock(PlatformTransactionManager.class);
    private final GoogleSignInService service = new GoogleSignInService(properties, requests, client, verifier, users,
            auth, mock(SignupSources.class), mock(PasswordService.class), mock(AccountTokenService.class), new TransactionTemplate(tm), CLOCK);

    /** A sign-in as this Google account while {@code owner} has the address. */
    private User ownerOf(String email, String sub) {
        when(tm.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        when(properties.configured()).thenReturn(true);
        when(requests.take("state")).thenReturn(Optional.of(new GoogleAuthRequests.Pending(GooglePurpose.LOGIN, null,
                "verifier", "nonce", CLOCK.instant().plusSeconds(60))));
        when(client.exchange(any(), any())).thenReturn("id-token");
        when(verifier.verify("id-token", "nonce")).thenReturn(new GoogleIdentity(sub, email));
        User owner = new User(email, "owner", "hash", CLOCK.instant());
        UUID id = UUID.randomUUID();
        when(users.findIdByEmail(email)).thenReturn(Optional.of(id));
        when(users.findById(id)).thenReturn(Optional.of(owner));
        return owner;
    }

    private void assertRefused(User owner, String linkedSub) {
        assertThatThrownBy(() -> service.login("code", "state", null))
                .isInstanceOfSatisfying(BusinessRuleException.class,
                        e -> assertThat(e.getCode()).isEqualTo(GoogleErrors.EMAIL_IN_USE));
        assertThat(owner.getGoogleSub()).isEqualTo(linkedSub);
        verify(users, never()).saveAndFlush(any(User.class));
        verify(auth, never()).tokensFor(any(User.class));
    }

    @Test
    void aVerifiedGmailAccountIsLockedThenReadLinkedAndSignedIn() {
        User owner = ownerOf("ada@gmail.com", "sub-1");
        owner.markEmailVerified(CLOCK.instant());
        AuthResponse tokens = mock(AuthResponse.class);
        when(auth.tokensFor(owner)).thenReturn(tokens);

        assertThat(service.login("code", "state", null)).isSameAs(tokens);
        assertThat(owner.getGoogleSub()).isEqualTo("sub-1");
        assertThat(owner.getGoogleEmail()).isEqualTo("ada@gmail.com");
        assertThat(owner.getPasswordHash()).isEqualTo("hash");
        InOrder order = inOrder(users);
        order.verify(users).lockById(any());
        order.verify(users).findById(any());
        order.verify(users).flush();
    }

    @Test
    void anUnverifiedAccountIsNotLinked() {
        assertRefused(ownerOf("ada@gmail.com", "sub-1"), null);
    }

    @Test
    void onlyTheExactGmailDomainIsLinked() {
        for (String email : new String[] {"ada@x.test", "ada@gmail.com.evil.com", "ada@googlemail.com",
                "ada@notgmail.com", "ada@mail.gmail.com"}) {
            User owner = ownerOf(email, "sub-1");
            owner.markEmailVerified(CLOCK.instant());
            assertRefused(owner, null);
        }
    }

    @Test
    void anAccountWithAnotherGoogleAccountDeletedOrMovedIsNotLinked() {
        User linked = ownerOf("ada@gmail.com", "sub-1");
        linked.markEmailVerified(CLOCK.instant());
        linked.linkGoogle("sub-other", "other@gmail.com");
        assertRefused(linked, "sub-other");

        // deleted, or the address changed, between the lookup and the lock
        User deleted = ownerOf("bob@gmail.com", "sub-1");
        deleted.markEmailVerified(CLOCK.instant());
        ReflectionTestUtils.setField(deleted, "deletedAt", CLOCK.instant());
        assertRefused(deleted, null);

        User moved = ownerOf("eve@gmail.com", "sub-1");
        moved.changeEmail("elsewhere@gmail.com", CLOCK.instant());
        assertRefused(moved, null);
    }

    @Test
    void generatedNamesAlwaysFollowTheUsernameRule() {
        for (String email : new String[] {"ab@x.test", "Ünal.Çelik@x.test", "a_very_long_address_name_indeed@x.test",
                "silinmis_abc@x.test", "__@x.test", "x@x.test"}) {
            String name = service.freeUsername(email);
            assertThat(name).as(email).matches(UsernameRules.INPUT_PATTERN);
            assertThat(User.isReservedUsername(name)).as(email).isFalse();
        }
        // taken names get a number and still fit 20 characters
        when(users.existsByUsernameIgnoreCase(any())).thenReturn(true, false);
        assertThat(service.freeUsername("a_very_long_address_name_indeed@x.test"))
                .matches(UsernameRules.INPUT_PATTERN);
    }

    @Test
    void aLostSignUpRaceIsRetriedAndThenSucceeds() {
        when(tm.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        when(properties.configured()).thenReturn(true);
        when(requests.take("state")).thenReturn(Optional.of(new GoogleAuthRequests.Pending(GooglePurpose.LOGIN, null,
                "verifier", "nonce", CLOCK.instant().plusSeconds(60))));
        when(client.exchange(any(), any())).thenReturn("id-token");
        when(verifier.verify("id-token", "nonce")).thenReturn(new GoogleIdentity("sub-1", "racer@x.test"));
        when(users.findByGoogleSub("sub-1")).thenReturn(Optional.empty());
        when(users.findIdByEmail("racer@x.test")).thenReturn(Optional.empty());
        when(users.saveAndFlush(any(User.class)))
                .thenThrow(new DataIntegrityViolationException("users_username_lower_key"))
                .thenAnswer(inv -> inv.getArgument(0));
        AuthResponse tokens = mock(AuthResponse.class);
        when(auth.tokensFor(any(User.class))).thenReturn(tokens);

        assertThat(service.login("code", "state", null)).isSameAs(tokens);
        verify(users, times(2)).saveAndFlush(any(User.class));
    }

    @Test
    void givesUpWithTheUsualFailureAfterThreeLostRaces() {
        when(tm.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        when(properties.configured()).thenReturn(true);
        when(requests.take("state")).thenReturn(Optional.of(new GoogleAuthRequests.Pending(GooglePurpose.LOGIN, null,
                "verifier", "nonce", CLOCK.instant().plusSeconds(60))));
        when(client.exchange(any(), any())).thenReturn("id-token");
        when(verifier.verify("id-token", "nonce")).thenReturn(new GoogleIdentity("sub-1", "racer@x.test"));
        when(users.saveAndFlush(any(User.class))).thenThrow(new DataIntegrityViolationException("clash"));

        assertThatThrownBy(() -> service.login("code", "state", null)).isInstanceOf(BusinessRuleException.class);
        verify(users, times(3)).saveAndFlush(any(User.class));
    }
}
