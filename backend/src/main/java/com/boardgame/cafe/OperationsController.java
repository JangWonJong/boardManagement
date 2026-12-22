package com.boardgame.cafe;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
public class OperationsController {
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");
    private static final String SHIFT_FIELDS = "id, staff_id, work_date, start_time, end_time, break_minutes, wage";
    private static final RowMapper<Employee> EMPLOYEE = (rs, i) ->
        new Employee(rs.getLong("id"), rs.getString("name"), rs.getInt("wage"));
    private static final RowMapper<Shift> SHIFT = (rs, i) -> new Shift(
        rs.getLong("id"), rs.getLong("staff_id"), rs.getObject("work_date", LocalDate.class),
        rs.getObject("start_time", LocalTime.class).format(CLOCK), rs.getObject("end_time", LocalTime.class).format(CLOCK),
        rs.getInt("break_minutes"), rs.getInt("wage"));

    private final JdbcTemplate db;
    private final EmployeeAccess access;

    public OperationsController(JdbcTemplate db, EmployeeAccess access) {
        this.access = access;
        this.db = db;
    }

    record Employee(long id, String name, int wage) {}
    record EmployeeInput(@NotBlank @Size(max = 30) String name, @NotNull @Positive Integer wage,
                         @Valid InitialShift schedule) {}
    record InitialShift(@NotNull LocalDate date,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String start,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String end,
        @NotNull @Min(0) @Max(1439) Integer breakMinutes, boolean repeat) {}
    record Shift(long id, long staffId, LocalDate date, String start, String end, int breakMinutes, int wage) {}
    record ShiftInput(
        @NotNull @Positive Long staffId, @NotNull LocalDate date,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String start,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String end,
        @NotNull @Min(0) @Max(1439) Integer breakMinutes,
        boolean repeat
    ) {}
    record PaidShift(long id, long staffId, LocalDate date, String start, String end, int breakMinutes,
                     int wage, Long approvalId, int minutes, long pay) {}
    record PayrollRow(Employee person, List<PaidShift> entries, long minutes, long pay) {}

    @GetMapping("/staff")
    public List<Employee> employees() {
        return db.query("SELECT id, name, wage FROM employees ORDER BY id", EMPLOYEE);
    }

    @PostMapping("/staff")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Employee createEmployee(@Valid @RequestBody EmployeeInput input) {
        Employee person = db.queryForObject("INSERT INTO employees(name, wage) VALUES (?, ?) RETURNING id, name, wage",
            EMPLOYEE, input.name().strip(), input.wage());
        access.register(person.id(), person.name());
        InitialShift s = input.schedule();
        if (s != null) createShifts(new ShiftInput(person.id(), s.date(), s.start(), s.end(), s.breakMinutes(), s.repeat()));
        return person;
    }

    @PutMapping("/staff/{id}")
    @Transactional
    public Employee updateEmployee(@PathVariable long id, @Valid @RequestBody EmployeeInput input) {
        Employee person = required(db.query("UPDATE employees SET name = ?, wage = ? WHERE id = ? RETURNING id, name, wage",
            EMPLOYEE, input.name().strip(), input.wage(), id), "직원을 찾을 수 없습니다.");
        access.rename(id,person.name());
        return person;
    }

    @DeleteMapping("/staff/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void deleteEmployee(@PathVariable long id) {
        try {
            db.update("DELETE FROM accounts WHERE employee_id = ? AND login_name IS NOT NULL", id);
            if (db.update("DELETE FROM employees WHERE id = ?", id) == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "직원을 찾을 수 없습니다.");
            }
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "연결된 계정이나 근무 기록이 있는 직원은 삭제할 수 없습니다.");
        }
    }

    @GetMapping("/shifts")
    public List<Shift> shifts(@RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to) {
        if (from == null && to == null) {
            return db.query("SELECT " + SHIFT_FIELDS + " FROM shifts ORDER BY work_date, start_time, id", SHIFT);
        }
        if (from == null || to == null || !from.isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "날짜 범위를 확인해 주세요.");
        }
        return db.query("SELECT " + SHIFT_FIELDS + " FROM shifts WHERE work_date >= ? AND work_date < ? ORDER BY work_date, start_time, id",
            SHIFT, from, to);
    }

    @PostMapping("/shifts")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public List<Shift> createShifts(@Valid @RequestBody ShiftInput input) {
        validateBreak(input);
        int wage = currentWage(input.staffId());
        List<Shift> result = new ArrayList<>();
        for (int week = 0; week < (input.repeat() ? 4 : 1); week++) {
            checkOverlap(input, input.date().plusWeeks(week), null);
            result.add(db.queryForObject(
                "INSERT INTO shifts(staff_id, work_date, start_time, end_time, break_minutes, wage) VALUES (?, ?, ?, ?, ?, ?) RETURNING " + SHIFT_FIELDS,
                SHIFT, input.staffId(), input.date().plusWeeks(week), LocalTime.parse(input.start()),
                LocalTime.parse(input.end()), input.breakMinutes(), wage));
        }
        return result;
    }

    @PutMapping("/shifts/{id}")
    @Transactional
    public Shift updateShift(@PathVariable long id, @Valid @RequestBody ShiftInput input) {
        validateBreak(input);
        long original = lockEmployees(id, input.staffId());
        Shift existing = required(db.query("SELECT " + SHIFT_FIELDS + " FROM shifts WHERE id = ? FOR UPDATE", SHIFT, id),
            "근무 일정을 찾을 수 없습니다.");
        if (original != existing.staffId()) throw new ResponseStatusException(HttpStatus.CONFLICT, "담당 직원이 변경되었습니다.");
        checkOverlap(input, input.date(), id);
        int wage = existing.staffId() == input.staffId() ? existing.wage() : currentWage(input.staffId());
        return db.queryForObject(
            "UPDATE shifts SET staff_id = ?, work_date = ?, start_time = ?, end_time = ?, break_minutes = ?, wage = ? WHERE id = ? RETURNING " + SHIFT_FIELDS,
            SHIFT, input.staffId(), input.date(), LocalTime.parse(input.start()), LocalTime.parse(input.end()), input.breakMinutes(), wage, id);
    }

    @DeleteMapping("/shifts/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void deleteShift(@PathVariable long id) {
        lockEmployees(id, null);
        if (db.update("DELETE FROM shifts WHERE id = ?", id) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "근무 일정을 찾을 수 없습니다.");
        }
    }

    @GetMapping("/me/payroll")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public PayrollRow personalPayroll(java.security.Principal principal, @RequestParam YearMonth month) {
        Employee person = required(db.query("""
            SELECT e.id, e.name, e.wage FROM employees e JOIN accounts a ON a.employee_id = e.id
            WHERE a.username = ? AND a.role = 'EMPLOYEE'
            """, EMPLOYEE, principal.getName()), "직원 계정을 찾을 수 없습니다.");
        return summarize(person, settled(month, person.id()));
    }

    @GetMapping("/payroll")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<PayrollRow> payroll(@RequestParam YearMonth month) {
        var entries = settled(month, null);
        Map<Long, List<PaidShift>> byEmployee = new HashMap<>();
        entries.forEach(shift -> byEmployee.computeIfAbsent(shift.staffId(), key -> new ArrayList<>()).add(shift));
        return employees().stream().map(person -> summarize(person, byEmployee.getOrDefault(person.id(), List.of()))).toList();
    }

    private List<PaidShift> settled(YearMonth month, Long staffId) {
        return db.query("""
            SELECT shift_id, staff_id, work_date, to_char(actual_start,'HH24:MI') AS start,
                   to_char(actual_end,'HH24:MI') AS finish, break_minutes, wage, approval_id, minutes, base_pay
            FROM work_settlement
            WHERE work_date >= ? AND work_date < ? AND (?::bigint IS NULL OR staff_id=?)
            ORDER BY work_date, actual_start, shift_id
            """, (rs, i) -> new PaidShift(rs.getLong("shift_id"), rs.getLong("staff_id"),
                rs.getObject("work_date", LocalDate.class), rs.getString("start"), rs.getString("finish"),
                rs.getInt("break_minutes"), rs.getInt("wage"), rs.getObject("approval_id", Long.class),
                rs.getInt("minutes"), rs.getLong("base_pay")),
            month.atDay(1), month.plusMonths(1).atDay(1), staffId, staffId);
    }

    private PayrollRow summarize(Employee person, List<PaidShift> work) {
        return new PayrollRow(person, work, work.stream().mapToLong(PaidShift::minutes).sum(),
            work.stream().mapToLong(PaidShift::pay).sum());
    }

    private long lockEmployees(long shiftId, Long next) {
        long original = required(db.queryForList("SELECT staff_id FROM shifts WHERE id=?", Long.class, shiftId),
            "근무 일정을 찾을 수 없습니다.");
        db.queryForList("SELECT id FROM employees WHERE id IN (?,?) ORDER BY id FOR UPDATE", Long.class, original, next);
        return original;
    }

    private void checkOverlap(ShiftInput input, LocalDate date, Long except) {
        LocalDateTime start = date.atTime(LocalTime.parse(input.start()));
        LocalDateTime end = start.plusMinutes(duration(input.start(), input.end()));
        if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM effective_work WHERE staff_id=? AND shift_id IS DISTINCT FROM ?
                    AND actual_start < ? AND actual_end > ?)
                """, Boolean.class, input.staffId(), except, end, start))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "다른 근무와 시간이 겹칩니다.");
        }
    }

    private int currentWage(long id) {
        return required(db.query("SELECT id, name, wage FROM employees WHERE id = ? FOR UPDATE", EMPLOYEE, id),
            "직원을 찾을 수 없습니다.").wage();
    }

    private static <T> T required(List<T> values, String detail) {
        if (values.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, detail);
        return values.get(0);
    }

    private static int duration(String start, String end) {
        int minutes = (int) Duration.between(LocalTime.parse(start), LocalTime.parse(end)).toMinutes();
        return minutes <= 0 ? minutes + 1440 : minutes;
    }

    private static void validateBreak(ShiftInput input) {
        if (input.breakMinutes() >= duration(input.start(), input.end())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "휴게시간은 전체 근무시간보다 짧아야 합니다.");
        }
    }
}
