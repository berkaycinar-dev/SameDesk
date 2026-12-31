package com.samedesk.backend.admin;

import com.samedesk.backend.admin.AdminRequests.ReportOutcome;
import com.samedesk.backend.admin.AdminViews.AuditRow;
import com.samedesk.backend.admin.AdminViews.FeedbackRow;
import com.samedesk.backend.admin.AdminViews.ReportsResponse;
import com.samedesk.backend.admin.AdminViews.UserDetail;
import com.samedesk.backend.admin.AdminViews.UsersResponse;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The panel's lists and actions (backend/ADMIN_PANEL.md). Not in contracts/openapi.yaml on purpose: that file is
 * public. {@link AdminGateFilter} lets only an open panel session in, and only admins to anything but GET.
 */
@RestController
@RequestMapping("/api/v1/admin")
class AdminController {

    enum Period {
        TODAY, LAUNCH, DAYS14
    }

    record EmailResponse(String email) {
        @Override
        public String toString() {
            return "EmailResponse[***]";
        }
    }

    private final AdminQueryService queries;
    private final AdminActionService actions;
    private final AdminAccessService access;

    AdminController(AdminQueryService queries, AdminActionService actions, AdminAccessService access) {
        this.queries = queries;
        this.actions = actions;
        this.access = access;
    }

    @GetMapping("/users")
    UsersResponse users(@RequestParam(defaultValue = "LAUNCH") Period period) {
        return queries.users(switch (period) {
            case TODAY -> queries.today();
            case LAUNCH -> queries.launchDay();
            case DAYS14 -> queries.today().minusDays(13);
        });
    }

    @GetMapping("/users/{id}")
    UserDetail user(@PathVariable UUID id) {
        return queries.user(id);
    }

    @GetMapping("/reports")
    ReportsResponse reports(@RequestParam(defaultValue = "true") boolean open) {
        return queries.reports(open);
    }

    @GetMapping("/feedback")
    List<FeedbackRow> feedback() {
        return queries.feedback();
    }

    @GetMapping("/audit")
    List<AuditRow> audit() {
        return queries.audit();
    }

    @PostMapping("/users/{id}/email")
    EmailResponse email(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller, @PathVariable UUID id,
                        @RequestBody AdminRequests.Code body) {
        access.requireFreshCode(caller, body.code());
        return new EmailResponse(actions.email(caller.userId(), id));
    }

    @PostMapping("/users/{id}/suspend")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void suspend(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller, @PathVariable UUID id,
                 @RequestBody AdminRequests.Code body) {
        access.requireFreshCode(caller, body.code());
        actions.suspend(caller.userId(), id);
    }

    @PostMapping("/users/{id}/reopen")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reopen(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller, @PathVariable UUID id,
                @RequestBody AdminRequests.Code body) {
        access.requireFreshCode(caller, body.code());
        actions.reopen(caller.userId(), id);
    }

    @PostMapping("/users/{id}/clear-name")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void clearName(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller, @PathVariable UUID id) {
        actions.clearName(caller.userId(), id);
    }

    @PostMapping("/users/{id}/clear-working-on")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void clearWorkingOn(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller, @PathVariable UUID id) {
        actions.clearWorkingOn(caller.userId(), id);
    }

    @PostMapping("/reports/{id}/close")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void closeReport(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller, @PathVariable UUID id,
                     @Valid @RequestBody AdminRequests.CloseReport body) {
        if (body.outcome() == ReportOutcome.SUSPENDED) {
            access.requireFreshCode(caller, body.code());
        }
        actions.closeReport(caller.userId(), id, body.outcome());
    }
}
