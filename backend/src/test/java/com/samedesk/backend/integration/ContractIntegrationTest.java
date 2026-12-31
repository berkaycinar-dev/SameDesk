package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.lang.reflect.RecordComponent;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AssignableTypeFilter;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import org.yaml.snakeyaml.Yaml;

/**
 * Contract test (R33): contracts/openapi.yaml against the code that really runs. Two checks, both read the contract
 * file, so a change on only one side fails the build.
 * <ul>
 *   <li>Routes: every /api controller endpoint (method and path) is in the contract and every contract operation
 *       exists in a controller.</li>
 *   <li>Shapes: for every schema whose name is a DTO record in the backend (RoomResponse, CreateRoomRequest, ...)
 *       the schema's property names equal the record's fields, and every required property exists in the record.</li>
 * </ul>
 * It does not validate values or types; those are covered by the endpoint tests. The mapping from schema name to
 * record is by simple name, so a contract schema with no record of that name (enums, inline shapes) is skipped.
 */
@EnabledIfDockerAvailable
class ContractIntegrationTest extends PostgresIntegrationTest {

    /**
     * Known differences, each with its reason. Empty on purpose: a new entry needs a reason, and the entry must
     * disappear when the difference is fixed (the test fails on an entry that is no longer needed).
     */
    private static final Set<String> ROUTES_NOT_IN_CONTRACT = Set.of();
    private static final Set<String> ROUTES_NOT_IN_CODE = Set.of();

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    @SuppressWarnings("unchecked")
    private static Map<String, Object> contract() throws IOException {
        Path file = Path.of("..", "contracts", "openapi.yaml");
        return new Yaml().load(Files.readString(file, StandardCharsets.UTF_8));
    }

    @Test
    @SuppressWarnings("unchecked")
    void everyEndpointIsInTheContractAndTheOtherWayRound() throws IOException {
        Set<String> inContract = new TreeSet<>();
        Map<String, Object> paths = (Map<String, Object>) contract().get("paths");
        paths.forEach((path, item) -> ((Map<String, Object>) item).keySet().stream()
                .filter(k -> Set.of("get", "post", "put", "patch", "delete").contains(k))
                .forEach(k -> inContract.add(k.toUpperCase() + " " + normalize(path))));

        Set<String> inCode = new TreeSet<>();
        mappings.getHandlerMethods().keySet().forEach(info -> {
            for (String path : info.getPatternValues()) {
                // The contract file is public; the admin panel's endpoints are described in backend/ADMIN_PANEL.md.
                if (!path.startsWith("/api/") || path.startsWith("/api/v1/admin/")) {
                    continue;
                }
                for (RequestMethod method : info.getMethodsCondition().getMethods()) {
                    inCode.add(method.name() + " " + normalize(path));
                }
            }
        });
        assertThat(inCode).hasSizeGreaterThan(20);

        Set<String> missingInContract = new TreeSet<>(inCode);
        missingInContract.removeAll(inContract);
        Set<String> missingInCode = new TreeSet<>(inContract);
        missingInCode.removeAll(inCode);

        assertThat(missingInContract).as("endpoints in the code but not in contracts/openapi.yaml")
                .isEqualTo(ROUTES_NOT_IN_CONTRACT);
        assertThat(missingInCode).as("operations in contracts/openapi.yaml with no controller endpoint")
                .isEqualTo(ROUTES_NOT_IN_CODE);
    }

    @Test
    @SuppressWarnings("unchecked")
    void schemaPropertiesMatchTheDtoRecords() throws Exception {
        Map<String, Object> schemas = (Map<String, Object>) ((Map<String, Object>) contract().get("components"))
                .get("schemas");
        Map<String, Class<?>> records = dtoRecords();

        Map<String, String> problems = new TreeMap<>();
        int compared = 0;
        for (Map.Entry<String, Object> entry : schemas.entrySet()) {
            Class<?> dto = records.get(entry.getKey());
            Map<String, Object> schema = (Map<String, Object>) entry.getValue();
            if (dto == null || !(schema.get("properties") instanceof Map<?, ?> properties)) {
                continue;
            }
            compared++;
            Set<String> inSchema = new TreeSet<>((Set<String>) properties.keySet());
            Set<String> inRecord = new TreeSet<>();
            for (RecordComponent c : dto.getRecordComponents()) {
                inRecord.add(c.getName());
            }
            Set<String> required = new TreeSet<>();
            if (schema.get("required") instanceof Iterable<?> list) {
                list.forEach(r -> required.add(r.toString()));
            }
            if (!inSchema.equals(inRecord)) {
                Set<String> onlySchema = new TreeSet<>(inSchema);
                onlySchema.removeAll(inRecord);
                Set<String> onlyRecord = new TreeSet<>(inRecord);
                onlyRecord.removeAll(inSchema);
                problems.put(entry.getKey(), "only in contract " + onlySchema + ", only in " + dto.getSimpleName()
                        + " " + onlyRecord);
            } else if (!inRecord.containsAll(required)) {
                problems.put(entry.getKey(), "required but not a field: " + required);
            }
        }
        assertThat(compared).as("schemas matched to a DTO record").isGreaterThan(20);
        assertThat(problems).as("contract schema vs DTO record").isEmpty();
    }

    /** Public and package-private records of the backend by simple name (nested ones too). */
    private static Map<String, Class<?>> dtoRecords() throws ClassNotFoundException {
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false) {
            @Override
            protected boolean isCandidateComponent(org.springframework.beans.factory.annotation.AnnotatedBeanDefinition d) {
                return true;
            }
        };
        scanner.addIncludeFilter(new AssignableTypeFilter(Record.class));
        Map<String, Class<?>> found = new TreeMap<>();
        for (BeanDefinition definition : scanner.findCandidateComponents("com.samedesk.backend")) {
            Class<?> type = Class.forName(definition.getBeanClassName());
            if (type.isRecord()) {
                found.putIfAbsent(type.getSimpleName(), type);
            }
        }
        return found;
    }

    /** "/api/v1/rooms/{roomId}" and ".../{id}" are the same route: parameter names are not part of it. */
    private static String normalize(String path) {
        return path.replaceAll("\\{[^/}]+}", "{}");
    }
}
