package com.samedesk.backend.user;

import java.util.Locale;

/**
 * The one user name rule: 3-20 lowercase letters a-z, digits or underscore (the site's rule). New names (sign-up,
 * change) are lowercased first, so "Ada_L" is accepted and stored as "ada_l". Names created before this rule (up to 30
 * characters, upper case) stay valid: nothing re-checks stored names, and the users_username_format check (V2) still
 * allows them.
 */
public final class UsernameRules {

    public static final int MIN = 3;
    public static final int MAX = 20;
    /** What a request may send: the rule, but with upper case allowed because it is lowercased before storing. */
    public static final String INPUT_PATTERN = "^[A-Za-z0-9_]{3,20}$";
    public static final String MESSAGE = "must be 3-20 letters, digits or underscore (lowercased)";
    /** What the database accepts (V2): legacy names included. */
    public static final String STORED_PATTERN = "^[A-Za-z0-9_]{3,30}$";

    private UsernameRules() {
    }

    /** Trims and lowercases a requested name (null stays null so bean validation reports it). */
    public static String normalize(String username) {
        return username == null ? null : username.strip().toLowerCase(Locale.ROOT);
    }
}
