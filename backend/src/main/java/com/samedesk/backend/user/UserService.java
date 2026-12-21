package com.samedesk.backend.user;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.UnauthorizedException;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Profile changes of the signed-in user. */
@Service
public class UserService {

    static final String USERNAME_TAKEN = "USERNAME_TAKEN";

    private final UserRepository users;

    public UserService(UserRepository users) {
        this.users = users;
    }

    /** Replaces the user's avatar. Room members see it on their next presence refresh. */
    @Transactional
    public UserResponse changeAvatar(UUID userId, Map<String, Object> avatar) {
        String json = AvatarRules.toJson(avatar);
        User user = loadActive(userId);
        user.changeAvatar(json);
        return UserResponse.from(user);
    }

    /** Whether a user name is still free (case is ignored, like the unique index). Public: used while signing up. */
    @Transactional(readOnly = true)
    public UsernameAvailabilityResponse usernameAvailable(String username) {
        return new UsernameAvailabilityResponse(username,
                !User.isReservedUsername(username) && !users.existsByUsernameIgnoreCase(username));
    }

    /**
     * Gives the user a new name. Changing only the case of one's own name is allowed; a name someone else has
     * (ignoring case) is 409 USERNAME_TAKEN, also when two requests race for it (the unique index decides). Room
     * members see it on their next presence refresh; the {@code username} claim of access tokens issued before stays
     * old until the next refresh.
     */
    @Transactional
    public UserResponse changeUsername(UUID userId, String username) {
        User user = loadActive(userId);
        if (user.getUsername().equals(username)) {
            return UserResponse.from(user);
        }
        if (User.isReservedUsername(username)
                || (!user.getUsername().equalsIgnoreCase(username) && users.existsByUsernameIgnoreCase(username))) {
            throw taken();
        }
        user.changeUsername(username);
        try {
            users.flush();
        } catch (DataIntegrityViolationException e) {
            throw taken();
        }
        return UserResponse.from(user);
    }

    /** An account being deleted (anonymized, V20) can no longer be written to: same answer as a missing one. */
    private User loadActive(UUID userId) {
        return users.findById(userId)
                .filter(u -> u.getDeletedAt() == null)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
    }

    private static BusinessRuleException taken() {
        return new BusinessRuleException(USERNAME_TAKEN, "This username is already taken.");
    }
}
