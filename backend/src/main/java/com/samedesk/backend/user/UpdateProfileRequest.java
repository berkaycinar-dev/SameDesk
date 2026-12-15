package com.samedesk.backend.user;

import java.util.List;

/**
 * Body of PUT /users/me/profile. Every field is optional: null (or left out) keeps the saved value, so a page that
 * changes one field sends only that one. "" clears a text (displayName: the user name is shown again). Checked by
 * {@link ProfileRules}. Matches UpdateProfileRequest in openapi.yaml.
 */
public record UpdateProfileRequest(String displayName, String bio, String accent, List<String> featuredBadges,
                                   List<String> blockOrder, List<String> hiddenBlocks, String workingOn,
                                   ProfileVisibility visibility) {
}
