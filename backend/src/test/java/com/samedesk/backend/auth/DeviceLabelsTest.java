package com.samedesk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class DeviceLabelsTest {

    @Test
    void commonBrowsersGetAShortLabel() {
        assertThat(DeviceLabels.of("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                + "Chrome/131.0.0.0 Safari/537.36")).isEqualTo("Chrome · Windows");
        assertThat(DeviceLabels.of("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                + "Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")).isEqualTo("Edge · Windows");
        assertThat(DeviceLabels.of("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 "
                + "(KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).isEqualTo("Safari · iOS");
        assertThat(DeviceLabels.of("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"))
                .isEqualTo("Firefox · Linux");
        assertThat(DeviceLabels.of("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
                + "Chrome/131.0.0.0 Mobile Safari/537.36")).isEqualTo("Chrome · Android");
        assertThat(DeviceLabels.of("bruno-runtime/1.0")).isEqualTo("API istemcisi");
    }

    @Test
    void unknownAgentsAreNotStoredAsTheyCame() {
        assertThat(DeviceLabels.of(null)).isEqualTo(DeviceLabels.UNKNOWN);
        assertThat(DeviceLabels.of("  ")).isEqualTo(DeviceLabels.UNKNOWN);
        assertThat(DeviceLabels.of("SomeBot/2.0 (+https://example.com)")).isEqualTo(DeviceLabels.UNKNOWN);
        assertThat(DeviceLabels.fromCurrentRequest()).isEqualTo(DeviceLabels.UNKNOWN);
    }
}
