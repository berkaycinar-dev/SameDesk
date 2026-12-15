package com.samedesk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.common.error.BusinessRuleException;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class PreferencesRulesTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private static JsonNode parse(String json) {
        return JSON.readTree(json);
    }

    private static String nested(int levels) {
        return "{\"a\":".repeat(levels - 1) + "{}" + "}".repeat(levels - 1);
    }

    @Test
    void keepsAnyKeysAndReturnsCompactJson() {
        assertThat(PreferencesRules.toJson(parse("{ \"theme\" : \"dark\", \"yeniAnahtar\": [1, 2], \"o\": {\"x\": null} }")))
                .isEqualTo("{\"theme\":\"dark\",\"yeniAnahtar\":[1,2],\"o\":{\"x\":null}}");
    }

    @Test
    void emptyObjectIsAllowed() {
        assertThat(PreferencesRules.toJson(parse("{}"))).isEqualTo("{}");
    }

    @Test
    void onlyObjectsAreAccepted() {
        for (String json : new String[] {"[]", "[{}]", "\"x\"", "5", "true", "null"}) {
            assertThatThrownBy(() -> PreferencesRules.toJson(parse(json)))
                    .as(json).isInstanceOf(BusinessRuleException.class)
                    .extracting(e -> ((BusinessRuleException) e).getCode()).isEqualTo("INVALID_PREFERENCES");
        }
        assertThatThrownBy(() -> PreferencesRules.toJson(null)).isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void depthLimitIsEightLevels() {
        assertThat(PreferencesRules.toJson(parse(nested(8)))).isNotBlank();
        assertThatThrownBy(() -> PreferencesRules.toJson(parse(nested(9)))).isInstanceOf(BusinessRuleException.class)
                .hasMessageContaining("nest");
        assertThatThrownBy(() -> PreferencesRules.toJson(parse("{\"a\":[[[[[[[[1]]]]]]]]}")))
                .isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void sizeLimitIsSixteenKilobytesOfUtf8() {
        // {"k":"<n chars>"} is 8 bytes of wrapping around the text.
        String fits = "{\"k\":\"" + "a".repeat(PreferencesRules.MAX_BYTES - 8) + "\"}";
        assertThat(PreferencesRules.toJson(parse(fits)).length()).isEqualTo(PreferencesRules.MAX_BYTES);

        String tooBig = "{\"k\":\"" + "a".repeat(PreferencesRules.MAX_BYTES - 7) + "\"}";
        assertThatThrownBy(() -> PreferencesRules.toJson(parse(tooBig))).isInstanceOf(BusinessRuleException.class)
                .hasMessageContaining("bytes");

        // Two-byte characters count by bytes, not by characters.
        String wide = "{\"k\":\"" + "ş".repeat(PreferencesRules.MAX_BYTES / 2) + "\"}";
        assertThatThrownBy(() -> PreferencesRules.toJson(parse(wide))).isInstanceOf(BusinessRuleException.class);
    }
}
