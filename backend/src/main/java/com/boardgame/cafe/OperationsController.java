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

    public OperationsController(JdbcTemplate db) {
        this.db = db;
    }

    record Employee(long id, String name, int wage) {}
    record EmployeeInput(@NotBlank @Size(max = 30) String name, @NotNull @Positive Integer wage) {}
    record Shift(long id, long staffId, LocalDate date, String start, String end, int breakMinutes, int wage) {}
    record ShiftInput(
        @NotNull @Positive Long staffId, @NotNull LocalDate date,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String start,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String end,
        @NotNull @Min(0) @Max(1439) Integer breakMinutes,
        boolean repeat
    ) {}
    record PayrollRow(Employee person, List<Shift> entries, long minutes, long pay) {}

    @GetMapping("/staff")
    public List<Employee> employees() {
        return db.query("SELECT id, name, wage FROM employees ORDER BY id", EMPLOYEE);
    }

    @PostMapping("/staff")
    @ResponseStatus(HttpStatus.CREATED)
    public Employee createEmployee(@Valid @RequestBody EmployeeInput input) {
        return db.queryForObject("INSERT INTO employees(name, wage) VALUES (?, ?) RETURNING id, name, wage",
            EMPLOYEE, input.name().strip(), input.wage());
    }

    @PutMapping("/staff/{id}")
    public Employee updateEmployee(@PathVariable long id, @Valid @RequestBody EmployeeInput input) {
        return required(db.query("UPDATE employees SET name = ?, wage = ? WHERE id = ? RETURNING id, name, wage",
            EMPLOYEE, input.name().strip(), input.wage(), id), "직원을 찾을 수 없습니다.");
    }

    @DeleteMapping("/staff/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteEmployee(@PathVariable long id) {
        try {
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
        Shift existing = required(db.query("SELECT " + SHIFT_FIELDS + " FROM shifts WHERE id = ? FOR UPDATE", SHIFT, id),
            "근무 일정을 찾을 수 없습니다.");
        int wage = existing.staffId() == input.staffId() ? existing.wage() : currentWage(input.staffId());
        return db.queryForObject(
            "UPDATE shifts SET staff_id = ?, work_date = ?, start_time = ?, end_time = ?, break_minutes = ?, wage = ? WHERE id = ? RETURNING " + SHIFT_FIELDS,
            SHIFT, input.staffId(), input.date(), LocalTime.parse(input.start()), LocalTime.parse(input.end()), input.breakMinutes(), wage, id);
    }

    @DeleteMapping("/shifts/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteShift(@PathVariable long id) {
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
        var work = db.query("SELECT " + SHIFT_FIELDS + " FROM shifts WHERE staff_id = ? AND work_date >= ? AND work_date < ? ORDER BY work_date, start_time, id",
            SHIFT, person.id(), month.atDay(1), month.plusMonths(1).atDay(1));
        return summarize(person, work);
    }

    @GetMapping("/payroll")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<PayrollRow> payroll(@RequestParam YearMonth month) {
        var entries = shifts(month.atDay(1), month.plusMonths(1).atDay(1));
        Map<Long, List<Shift>> byEmployee = new HashMap<>();
        entries.forEach(shift -> byEmployee.computeIfAbsent(shift.staffId(), key -> new ArrayList<>()).add(shift));
        return employees().stream().map(person -> summarize(person, byEmployee.getOrDefault(person.id(), List.of()))).toList();
    }

    private PayrollRow summarize(Employee person, List<Shift> work) {
        long minutes = work.stream().mapToLong(this::paidMinutes).sum();
        long pay = work.stream().mapToLong(shift -> (paidMinutes(shift) * shift.wage() + 30L) / 60L).sum();
        return new PayrollRow(person, work, minutes, pay);
    }

    private int currentWage(long id) {
        return required(db.query("SELECT id, name, wage FROM employees WHERE id = ? FOR KEY SHARE", EMPLOYEE, id),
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

    private long paidMinutes(Shift shift) {
        return duration(shift.start(), shift.end()) - shift.breakMinutes();
    }
}
