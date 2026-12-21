package com.samedesk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.UnauthorizedException;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class UserServiceTest {

    private static final UUID ME = UUID.randomUUID();

    private final UserRepository users = mock(UserRepository.class);
    private final UserService service = new UserService(users);

    @Test
    void storesTheAvatarAndReturnsIt() {
        User user = new User("ada@example.com", "ada_l", "hash", Instant.parse("2026-11-07T10:00:00Z"));
        when(users.findById(ME)).thenReturn(Optional.of(user));

        UserResponse res = service.changeAvatar(ME, Map.of("body", "female"));

        assertThat(user.getAvatar()).isEqualTo("{\"body\":\"female\"}");
        assertThat(res.avatar()).isEqualTo("{\"body\":\"female\"}");
    }

    @Test
    void invalidAvatarIsRefusedBeforeLoadingTheUser() {
        assertThatThrownBy(() -> service.changeAvatar(ME, Map.of("size", 3)))
                .isInstanceOf(BusinessRuleException.class);
        verify(users, never()).findById(any());
    }

    @Test
    void deletedAccountIsUnauthenticated() {
        when(users.findById(ME)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.changeAvatar(ME, Map.of("body", "male")))
                .isInstanceOf(UnauthorizedException.class);
    }

    @Test
    void anAccountThatWasDeletedCannotChangeAvatarOrUsername() {
        User user = new User("ada@example.com", "ada_l", "hash", Instant.EPOCH);
        org.springframework.test.util.ReflectionTestUtils.setField(user, "id", ME);
        user.anonymize(Instant.parse("2026-12-20T10:00:00Z"));
        String avatarBefore = user.getAvatar();
        String nameBefore = user.getUsername();
        when(users.findById(ME)).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> service.changeAvatar(ME, Map.of("body", "male")))
                .isInstanceOf(UnauthorizedException.class);
        assertThatThrownBy(() -> service.changeUsername(ME, "new_name")).isInstanceOf(UnauthorizedException.class);

        assertThat(user.getAvatar()).isEqualTo(avatarBefore);
        assertThat(user.getUsername()).isEqualTo(nameBefore);
    }

    @Test
    void changeUsernameRefusesSomeoneElsesNameButAllowsAChangeOfCase() {
        User user = new User("ada@example.com", "ada_l", "hash", Instant.EPOCH);
        when(users.findById(ME)).thenReturn(Optional.of(user));
        when(users.existsByUsernameIgnoreCase("grace")).thenReturn(true);
        when(users.existsByUsernameIgnoreCase("ADA_L")).thenReturn(true);

        assertThatThrownBy(() -> service.changeUsername(ME, "grace")).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo("USERNAME_TAKEN");

        assertThat(service.changeUsername(ME, "ADA_L").username()).isEqualTo("ADA_L");
        assertThat(service.changeUsername(ME, "ada_lovelace").username()).isEqualTo("ada_lovelace");
    }

    @Test
    void changeUsernameLosingARaceIsUsernameTaken() {
        User user = new User("ada@example.com", "ada_l", "hash", Instant.EPOCH);
        when(users.findById(ME)).thenReturn(Optional.of(user));
        org.mockito.Mockito.doThrow(new org.springframework.dao.DataIntegrityViolationException("users_username_lower_key"))
                .when(users).flush();

        assertThatThrownBy(() -> service.changeUsername(ME, "grace")).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo("USERNAME_TAKEN");
    }

    @Test
    void availabilityIgnoresCase() {
        when(users.existsByUsernameIgnoreCase("Ada_L")).thenReturn(true);

        assertThat(service.usernameAvailable("Ada_L").available()).isFalse();
        assertThat(service.usernameAvailable("grace").available()).isTrue();
    }

    @Test
    void namesOfDeletedAccountsAreNeverAvailable() {
        User user = new User("ada@example.com", "ada_l", "hash", Instant.EPOCH);
        when(users.findById(ME)).thenReturn(Optional.of(user));

        assertThat(service.usernameAvailable("Silinmis_abc").available()).isFalse();
        assertThatThrownBy(() -> service.changeUsername(ME, "silinmis_x1")).isInstanceOf(BusinessRuleException.class)
                .extracting("code").isEqualTo("USERNAME_TAKEN");
    }

    @Test
    void anonymizeReplacesEverythingThatIdentifiesThePerson() {
        User user = new User("ada@example.com", "ada_l", "hash", Instant.EPOCH);
        UUID id = UUID.randomUUID();
        org.springframework.test.util.ReflectionTestUtils.setField(user, "id", id);
        user.markEmailVerified(Instant.EPOCH);

        user.anonymize(Instant.EPOCH);

        assertThat(user.getEmail()).startsWith("deleted-").endsWith("@deleted.invalid").doesNotContain("ada");
        assertThat(user.getUsername()).matches(UsernameRules.STORED_PATTERN).startsWith(User.DELETED_USERNAME_PREFIX);
        assertThat(user.getAvatar()).isNull();
        assertThat(user.isEmailVerified()).isFalse();
        assertThat(user.getDeletedAt()).isEqualTo(Instant.EPOCH);
        assertThat(user.getTokenVersion()).isEqualTo(1);
    }
}
