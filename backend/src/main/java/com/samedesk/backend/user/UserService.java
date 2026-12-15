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

    /** Same rule as registration and the users_username_format check (V2). */
    public static final String USERNAME_PATTERN = "^[A-Za-z0-9_]{3,30}$";
    static final String USERNAME_TAKEN = "USERNAME_TAKEN";

    private final UserRepository users;

    public UserService(UserRepository users) {
        this.users = users;
    }

    /** Replaces the user's avatar. Room members see it on their next presence refresh. */
    @Transactional
    public UserResponse changeAvatar(UUID userId, Map<String, Object> avatar) {
        String json = AvatarRules.toJson(avatar);
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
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
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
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

    private static BusinessRuleException taken() {
        return new BusinessRuleException(USERNAME_TAKEN, "This username is already taken.");
    }
}
