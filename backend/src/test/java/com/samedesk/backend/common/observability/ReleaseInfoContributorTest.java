package com.samedesk.backend.common.observability;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.actuate.info.Info;
import org.springframework.boot.info.BuildProperties;

class ReleaseInfoContributorTest {

    @Test
    void exposesOnlyPublicArtifactFields() {
        var properties = new Properties();
        properties.setProperty("version", "0.1.0-SNAPSHOT");
        properties.setProperty("revision", "AB".repeat(20));
        properties.setProperty("time", "2026-11-28T10:00:00Z");
        properties.setProperty("db.password", "must-not-appear");
        properties.setProperty("group", "private-build-detail");

        assertThat(info(properties)).containsOnlyKeys("release");
        assertThat(release(properties)).containsExactlyInAnyOrderEntriesOf(Map.of(
                "service", "samedesk-backend", "version", "0.1.0-SNAPSHOT",
                "revision", "ab".repeat(20), "revisionShort", "ab".repeat(6),
                "builtAt", "2026-11-28T10:00:00Z"));
    }

    @Test
    void missingBuildMetadataDoesNotPreventStartupOrInventIdentity() {
        assertThat(release(null)).containsExactlyInAnyOrderEntriesOf(Map.of(
                "service", "samedesk-backend", "version", "unknown",
                "revision", "unknown", "revisionShort", "unknown"));
    }

    @Test
    void acceptsFullSha256ObjectIds() {
        var properties = new Properties();
        properties.setProperty("revision", "12".repeat(32));
        assertThat(release(properties)).containsEntry("revision", "12".repeat(32))
                .containsEntry("revisionShort", "12".repeat(6));
    }

    @Test
    void rejectsAbbreviationsAndArbitraryBuildArgumentContent() {
        for (String invalid : new String[] {"main", "abcdef1", "secret-value", "a".repeat(41),
                "a".repeat(40) + "\n", "unknown", ""}) {
            var properties = new Properties();
            properties.setProperty("revision", invalid);
            assertThat(release(properties)).containsEntry("revision", "unknown")
                    .containsEntry("revisionShort", "unknown");
        }
    }

    @Test
    void absentRevisionIsUnknownEvenWhenVersionIsPresent() {
        var properties = new Properties();
        properties.setProperty("version", "1.0.0");
        assertThat(release(properties)).containsEntry("version", "1.0.0")
                .containsEntry("revision", "unknown");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> release(Properties properties) {
        return (Map<String, Object>) info(properties).get("release");
    }

    private static Map<String, Object> info(Properties properties) {
        var factory = new StaticListableBeanFactory();
        if (properties != null) {
            factory.addBean("buildProperties", new BuildProperties(properties));
        }
        var contributor = new ReleaseInfoContributor(factory.getBeanProvider(BuildProperties.class));
        var builder = new Info.Builder();
        contributor.contribute(builder);
        return builder.build().getDetails();
    }
}
