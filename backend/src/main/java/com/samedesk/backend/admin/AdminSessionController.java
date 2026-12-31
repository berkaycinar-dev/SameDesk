package com.samedesk.backend.admin;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The second step of the panel's sign-in: pairing a phone, entering a code, leaving. */
@RestController
@RequestMapping("/api/v1/admin")
class AdminSessionController {

    /** step: PAIR (no phone yet), CODE (enter a code) or OPEN. lockedSeconds: no code is accepted until then. */
    record SessionResponse(AdminRole role, String step, int idleMinutes, long lockedSeconds, int backupCodesLeft) {
    }

    record TokenResponse(String token) {
        @Override
        public String toString() {
            return "TokenResponse[***]";
        }
    }

    private final AdminAccessService access;
    private final AdminProperties props;

    AdminSessionController(AdminAccessService access, AdminProperties props) {
        this.access = access;
        this.props = props;
    }

    @GetMapping("/session")
    SessionResponse session(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller) {
        return new SessionResponse(caller.role(), !caller.paired() ? "PAIR" : caller.open() ? "OPEN" : "CODE",
                props.idleMinutes(), access.lockedSeconds(caller.userId()), access.backupCodesLeft(caller.userId()));
    }

    @PostMapping("/session")
    TokenResponse unlock(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller,
                         @RequestBody AdminRequests.Code body) {
        return new TokenResponse(access.unlock(caller, body.code()));
    }

    @DeleteMapping("/session")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void leave(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller,
               @RequestHeader(name = AdminGateFilter.TOKEN_HEADER, required = false) String token) {
        access.lock(caller, token);
    }

    @PostMapping("/pairing")
    PairingResponse startPairing(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller,
                                 @RequestBody AdminRequests.Setup body) {
        return access.startPairing(caller, body.setupCode());
    }

    @PostMapping("/pairing/confirm")
    PairedResponse pair(@RequestAttribute(AdminGateFilter.CALLER) AdminCaller caller,
                        @RequestBody AdminRequests.Setup body) {
        return access.pair(caller, body.setupCode(), body.code());
    }
}
