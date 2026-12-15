package com.samedesk.backend.user;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.nio.charset.StandardCharsets;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Checks a preferences document before it is stored: a JSON object, at most 16 KB as compact JSON (UTF-8) and at most
 * 8 levels of objects and arrays. Keys are free (the frontend owns the names), only the size is bounded.
 */
final class PreferencesRules {

    static final String INVALID = "INVALID_PREFERENCES";
    static final int MAX_BYTES = 16 * 1024;
    static final int MAX_DEPTH = 8;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private PreferencesRules() {
    }

    /** Returns the document as compact JSON, or throws INVALID_PREFERENCES. */
    static String toJson(JsonNode document) {
        if (document == null || !document.isObject()) {
            throw invalid("Preferences must be a JSON object.");
        }
        if (depth(document) > MAX_DEPTH) {
            throw invalid("Preferences may nest at most " + MAX_DEPTH + " levels.");
        }
        String json = JSON.writeValueAsString(document);
        if (json.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw invalid("Preferences may be at most " + MAX_BYTES + " bytes.");
        }
        return json;
    }

    /** Levels of containers: {} is 1, {"a":{}} is 2, scalars add none. */
    private static int depth(JsonNode node) {
        if (!node.isContainer()) {
            return 0;
        }
        int deepest = 0;
        for (JsonNode child : node) {
            deepest = Math.max(deepest, depth(child));
        }
        return deepest + 1;
    }

    private static BusinessRuleException invalid(String message) {
        return new BusinessRuleException(INVALID, message);
    }
}
