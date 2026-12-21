package com.samedesk.backend.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.util.List;
import org.junit.jupiter.api.Test;

class ProfileRulesTest {

    @Test
    void displayNameIsOneLineAndCountsWhatPeopleSee() {
        assertThat(ProfileRules.displayName("  Ada \n  Lovelace ")).isEqualTo("Ada Lovelace");
        assertThat(ProfileRules.displayName("   ")).isNull();
        // a family emoji (several code points) and a letter with a combining accent are one character each
        assertThat(ProfileRules.visibleLength("👨‍👩‍👧é")).isEqualTo(2);
        assertThat(ProfileRules.displayName("ş".repeat(40))).hasSize(40);
        assertThatThrownBy(() -> ProfileRules.displayName("ş".repeat(41)))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> {
                    assertThat(e.getCode()).isEqualTo("INVALID_PROFILE");
                    assertThat(e.getDetails()).containsEntry("field", "displayName");
                });
    }

    @Test
    void displayNameStaysInsideTheColumnEvenWhenFewCharactersLookLong() {
        // 40 visible characters, but 40 x 7 = 280 code points: more than varchar(160) takes.
        String family = "\uD83D\uDC69\u200D\uD83D\uDC69\u200D\uD83D\uDC67\u200D\uD83D\uDC66";
        assertThat(ProfileRules.visibleLength(family.repeat(40))).isEqualTo(40);
        assertThatThrownBy(() -> ProfileRules.displayName(family.repeat(40)))
                .isInstanceOfSatisfying(BusinessRuleException.class, e -> {
                    assertThat(e.getCode()).isEqualTo("INVALID_PROFILE");
                    assertThat(e.getDetails()).containsEntry("field", "displayName");
                });
        assertThat(ProfileRules.displayName(family.repeat(20))).isNotNull();
    }

    @Test
    void bioKeepsLineBreaksButNotControlCharacters() {
        assertThat(ProfileRules.bio("  bir\r\n\n\n\niki  ")).isEqualTo("bir\n\niki");
        assertThatThrownBy(() -> ProfileRules.bio("a\u0000b")).isInstanceOf(BusinessRuleException.class);
        assertThatThrownBy(() -> ProfileRules.bio("x".repeat(161))).isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void listsHoldKnownIdsOnce() {
        assertThat(ProfileRules.featured(List.of("streak", "streak", "github"))).containsExactly("streak", "github");
        assertThat(ProfileRules.blockOrder(List.of("calendar"))).containsExactly("calendar", "stats", "badges");
        assertThat(ProfileRules.accent("DENIZ")).isEqualTo("deniz");
        assertThatThrownBy(() -> ProfileRules.hiddenBlocks(List.of("x"))).isInstanceOf(BusinessRuleException.class);
        assertThatThrownBy(() -> ProfileRules.workingOn("w".repeat(61))).isInstanceOf(BusinessRuleException.class);
    }
}
