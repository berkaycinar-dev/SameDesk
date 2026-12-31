package com.samedesk.backend.auth;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Where a new account came from: campaign tags of the first address and the site that linked to it. Only a hint from
 * the browser, so nothing here is refused: a value that does not fit is dropped and the sign-up goes on.
 *
 * @param referrer host name only; an address with a path is not kept
 */
public record SignupSource(String utmSource, String utmMedium, String utmCampaign, String referrer) {

    private static final int MAX_TAG = 80;
    private static final int MAX_HOST = 100;
    /** Tags are plain names. An "@" (an e-mail address put into a link) or anything else unusual drops the tag. */
    private static final Pattern TAG = Pattern.compile("[\\p{L}\\p{N} ._+-]{1," + MAX_TAG + "}");
    private static final Pattern HOST = Pattern.compile("[a-z0-9-]+(\\.[a-z0-9-]+)+");

    public SignupSource {
        utmSource = tag(utmSource);
        utmMedium = tag(utmMedium);
        utmCampaign = tag(utmCampaign);
        referrer = host(referrer);
    }

    private static String tag(String value) {
        String v = value == null ? "" : value.strip().toLowerCase(Locale.ROOT);
        return TAG.matcher(v).matches() ? v : null;
    }

    private static String host(String value) {
        String v = value == null ? "" : value.strip().toLowerCase(Locale.ROOT);
        return v.length() <= MAX_HOST && HOST.matcher(v).matches() ? v : null;
    }
}
