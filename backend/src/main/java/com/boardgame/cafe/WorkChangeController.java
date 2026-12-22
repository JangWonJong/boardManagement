package com.boardgame.cafe;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class WorkChangeController {
    private final WorkChangeService service;

    WorkChangeController(WorkChangeService service) {
        this.service = service;
    }

    record Request(@NotNull @Positive Long shiftId, @Positive Long baseApprovalId,
                   @NotNull LocalDateTime requestedStart, @NotNull LocalDateTime requestedEnd,
                   @NotBlank @Size(max=300) String reason) {}
    record Rejection(@NotBlank @Size(max=300) String note) {}
    enum Status { PENDING, APPROVED, REJECTED, CANCELLED }

    @PostMapping("/me/work-changes")
    @ResponseStatus(HttpStatus.CREATED)
    WorkChangeService.Change request(Principal user, @Valid @RequestBody Request request) {
        return service.submit(user.getName(), request);
    }

    @GetMapping("/me/work-changes")
    List<WorkChangeService.Change> mine(Principal user, @RequestParam(required=false) Status status) {
        return service.list(user.getName(), status);
    }

    @PostMapping("/me/work-changes/{id}/cancel")
    WorkChangeService.Change cancel(Principal user, @PathVariable long id) {
        return service.decide(user.getName(), id, Status.CANCELLED, null);
    }

    @GetMapping("/work-changes")
    List<WorkChangeService.Change> inbox(@RequestParam(required=false) Status status) {
        return service.list(null, status);
    }

    @PostMapping("/work-changes/{id}/approve")
    WorkChangeService.Change approve(Principal user, @PathVariable long id) {
        return service.decide(user.getName(), id, Status.APPROVED, null);
    }

    @PostMapping("/work-changes/{id}/reject")
    WorkChangeService.Change reject(Principal user, @PathVariable long id, @Valid @RequestBody Rejection input) {
        return service.decide(user.getName(), id, Status.REJECTED, input.note().strip());
    }
}
