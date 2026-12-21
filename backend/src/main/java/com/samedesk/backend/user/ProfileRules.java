package com.samedesk.backend.user;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.text.BreakIterator;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Checks and cleans profile fields before they are stored (V29). The limits are the site's (nameRules.js,
 * profileStats.js, workingOn.js): display name 40 visible characters, about text 160 and the working-on line 60
 * characters. Ids are the site's names. A wrong value is 409 INVALID_PROFILE with {@code details.field}.
 */
public final class ProfileRules {

    static final String INVALID = "INVALID_PROFILE";
    public static final int DISPLAY_NAME_MAX = 40;
    /** users.display_name is varchar(160): code points, whatever the visible count says (V29). */
    static final int DISPLAY_NAME_COLUMN = 160;
    public static final int BIO_MAX = 160;
    public static final int WORKING_ON_MAX = 60;
    public static final int FEATURED_MAX = 3;
    public static final List<String> ACCENTS = List.of("kiremit", "bal", "yaprak", "deniz", "kursun");
    public static final String DEFAULT_ACCENT = ACCENTS.getFirst();
    public static final List<String> BLOCKS = List.of("stats", "calendar", "badges");
    public static final List<String> BADGES = List.of("streak", "hours", "pomodoro", "goals", "github");

    private ProfileRules() {
    }

    /** Spaces collapsed and trimmed; "" becomes null (the user name is shown). Longer than 40 visible characters: 409. */
    static String displayName(String value) {
        String clean = oneLine(value, "displayName");
        if (clean.isEmpty()) {
            return null;
        }
        // 40 visible characters can still be hundreds of code points (long emoji sequences): the column is the limit.
        if (visibleLength(clean) > DISPLAY_NAME_MAX || clean.codePointCount(0, clean.length()) > DISPLAY_NAME_COLUMN) {
            throw invalid("displayName", "Display name may be at most " + DISPLAY_NAME_MAX + " characters.");
        }
        return clean;
    }

    /** Spaces collapsed and trimmed; "" becomes null (no line). */
    static String workingOn(String value) {
        String clean = oneLine(value, "workingOn");
        if (clean.codePointCount(0, clean.length()) > WORKING_ON_MAX) {
            throw invalid("workingOn", "Working-on line may be at most " + WORKING_ON_MAX + " characters.");
        }
        return clean.isEmpty() ? null : clean;
    }

    /** Trimmed; line breaks kept (at most two in a row), other control characters refused. */
    static String bio(String value) {
        String clean = value.replace("\r\n", "\n").strip().replaceAll("\n{3,}", "\n\n");
        if (clean.codePoints().anyMatch(c -> c != '\n' && Character.isISOControl(c))) {
            throw invalid("bio", "About text may not contain control characters.");
        }
        if (clean.codePointCount(0, clean.length()) > BIO_MAX) {
            throw invalid("bio", "About text may be at most " + BIO_MAX + " characters.");
        }
        return clean;
    }

    static String accent(String value) {
        String id = value.toLowerCase(Locale.ROOT);
        if (!ACCENTS.contains(id)) {
            throw invalid("accent", "Unknown accent: " + value + ". One of " + ACCENTS + ".");
        }
        return id;
    }

    /** Known badge ids, no repeats, at most 3, in the order sent. */
    static List<String> featured(List<String> ids) {
        List<String> out = known(ids, BADGES, "featuredBadges");
        if (out.size() > FEATURED_MAX) {
            throw invalid("featuredBadges", "At most " + FEATURED_MAX + " featured badges.");
        }
        return out;
    }

    /** Known block ids in the order sent; blocks left out are added at the end in the default order. */
    static List<String> blockOrder(List<String> ids) {
        List<String> out = new ArrayList<>(known(ids, BLOCKS, "blockOrder"));
        BLOCKS.stream().filter(b -> !out.contains(b)).forEach(out::add);
        return out;
    }

    static List<String> hiddenBlocks(List<String> ids) {
        return known(ids, BLOCKS, "hiddenBlocks");
    }

    private static List<String> known(List<String> ids, List<String> allowed, String field) {
        Set<String> out = new LinkedHashSet<>();
        for (String id : ids) {
            if (id == null || !allowed.contains(id)) {
                throw invalid(field, "Unknown id in " + field + ": " + id + ". One of " + allowed + ".");
            }
            out.add(id);
        }
        return List.copyOf(out);
    }

    private static String oneLine(String value, String field) {
        if (value.codePoints().anyMatch(c -> Character.isISOControl(c) && !Character.isWhitespace(c))) {
            throw invalid(field, field + " may not contain control characters.");
        }
        return value.replaceAll("\\s+", " ").strip();
    }

    /** What a person counts as characters: an emoji or a letter with its accents is one. */
    static int visibleLength(String text) {
        BreakIterator it = BreakIterator.getCharacterInstance(Locale.ROOT);
        it.setText(text);
        int n = 0;
        while (it.next() != BreakIterator.DONE) {
            n++;
        }
        return n;
    }

    private static BusinessRuleException invalid(String field, String message) {
        return new BusinessRuleException(INVALID, message, Map.of("field", field));
    }
}
