package com.samedesk.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Locale;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * A short, human label for the device list ("Chrome · Windows"), made from the User-Agent of the request that signs
 * in. Only the label is stored: not the raw header (fingerprinting detail) and not the IP. Unknown agents get
 * {@link #UNKNOWN}. The label is a hint for the person, never used for security decisions.
 */
public final class DeviceLabels {

    public static final String UNKNOWN = "Bilinmeyen cihaz";

    private DeviceLabels() {
    }

    /** The label for the HTTP request being served, or {@link #UNKNOWN} outside a request. */
    public static String fromCurrentRequest() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes) {
            HttpServletRequest request = attributes.getRequest();
            return of(request.getHeader("User-Agent"));
        }
        return UNKNOWN;
    }

    static String of(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) {
            return UNKNOWN;
        }
        String ua = userAgent.toLowerCase(Locale.ROOT);
        String browser = browser(ua);
        String os = os(ua);
        if (browser == null && os == null) {
            return UNKNOWN;
        }
        if (browser == null || os == null) {
            return browser != null ? browser : os;
        }
        return browser + " · " + os;
    }

    private static String browser(String ua) {
        // Order matters: Edge and Opera also say "chrome", Chrome also says "safari".
        if (ua.contains("edg/") || ua.contains("edga/") || ua.contains("edgios/")) {
            return "Edge";
        }
        if (ua.contains("opr/") || ua.contains("opera")) {
            return "Opera";
        }
        if (ua.contains("firefox/") || ua.contains("fxios/")) {
            return "Firefox";
        }
        if (ua.contains("chrome/") || ua.contains("crios/")) {
            return "Chrome";
        }
        if (ua.contains("safari/")) {
            return "Safari";
        }
        if (ua.contains("bruno") || ua.contains("postman") || ua.contains("curl/") || ua.contains("insomnia")) {
            return "API istemcisi";
        }
        return null;
    }

    private static String os(String ua) {
        if (ua.contains("android")) {
            return "Android";
        }
        if (ua.contains("iphone") || ua.contains("ipad") || ua.contains("ipod")) {
            return "iOS";
        }
        if (ua.contains("windows")) {
            return "Windows";
        }
        if (ua.contains("mac os x") || ua.contains("macintosh")) {
            return "macOS";
        }
        if (ua.contains("cros")) {
            return "ChromeOS";
        }
        if (ua.contains("linux")) {
            return "Linux";
        }
        return null;
    }
}
