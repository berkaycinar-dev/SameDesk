package com.samedesk.backend.common.observability;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.actuate.info.Info;
import org.springframework.boot.actuate.info.InfoContributor;
import org.springframework.boot.info.BuildProperties;
import org.springframework.stereotype.Component;

/** Public artifact identity, deliberately independent of runtime environment variables. */
@Component
public class ReleaseInfoContributor implements InfoContributor {

    private final Map<String, Object> release;

    public ReleaseInfoContributor(ObjectProvider<BuildProperties> buildProperties) {
        BuildProperties build = buildProperties.getIfAvailable();
        String revision = normalizeRevision(build == null ? null : build.get("revision"));
        var fields = new LinkedHashMap<String, Object>();
        fields.put("service", "samedesk-backend");
        fields.put("version", build == null || build.getVersion() == null ? "unknown" : build.getVersion());
        fields.put("revision", revision);
        fields.put("revisionShort", revision.equals("unknown") ? "unknown" : revision.substring(0, 12));
        if (build != null && build.getTime() != null) {
            fields.put("builtAt", build.getTime().toString());
        }
        release = Collections.unmodifiableMap(fields);
    }

    @Override
    public void contribute(Info.Builder builder) {
        builder.withDetail("release", release);
    }

    private static String normalizeRevision(String value) {
        if (value == null || !value.matches("(?i)(?:[0-9a-f]{40}|[0-9a-f]{64})")) {
            return "unknown";
        }
        return value.toLowerCase(Locale.ROOT);
    }
}
