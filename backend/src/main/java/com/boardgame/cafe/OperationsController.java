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
        new Employee(rs.getLong("id"), rs.getString("name"), rs.getInt("wage"), rs.getObject("grade_id", Long.class),
            rs.getObject("hired_on", LocalDate.class), rs.getString("employment"), rs.getInt("initial_wage"));
    private static final RowMapper<Shift> SHIFT = (rs, i) -> new Shift(
        rs.getLong("id"), rs.getLong("staff_id"), rs.getObject("work_date", LocalDate.class),
        rs.getObject("start_time", LocalTime.class).format(CLOCK), rs.getObject("end_time", LocalTime.class).format(CLOCK),
        rs.getInt("break_minutes"), rs.getInt("wage"));

    private final JdbcTemplate db;
    private final EmployeeAccess access;

    private final PayrollBook book;

    private final WeeklyHoliday holidays;

    public OperationsController(JdbcTemplate db, EmployeeAccess access, PayrollBook book, WeeklyHoliday holidays) {
        this.holidays=holidays;
        this.book = book;
        this.access = access;
        this.db = db;
    }

    record Employee(long id, String name, int wage, Long gradeId, LocalDate hiredOn, String employment, int initialWage) {}
    record EmployeeInput(@NotBlank @Size(max = 30) String name, @Positive Integer wage, @Positive Long gradeId,
                         LocalDate hiredOn, LocalDate wageFrom, @Valid InitialShift schedule) {}
    record InitialShift(@NotNull LocalDate date,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String start,
        @NotNull @Pattern(regexp = "(?:[01][0-9]|2[0-3]):[0-5][0-9]") String end,
        @NotNull @Min(0) @Max(1439) Integer breakMinutes, boolean repeat,
        @Size(min=1,max=300) List<@NotNull LocalDate> dates) {}
    record Batch(@NotEmpty @Size(max=300) List<@NotNull @Valid ShiftInput> rows) {}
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
    record PayrollRow(Employee person, List<PaidShift> entries, long minutes, long pay, WeeklyHoliday.Review holiday) {}

    private static final String TIME = "(?:[01][0-9]|2[0-3]):[0-5][0-9]";
    record PatternDay(@NotNull @Min(0) @Max(6) Integer weekday,
                      @NotNull @Pattern(regexp=TIME) String start,
                      @NotNull @Pattern(regexp=TIME) String end,
                      @NotNull @Min(0) @Max(1439) Integer breakMinutes) {}
    record PatternInput(@NotNull @Size(max=7) List<@NotNull @Valid PatternDay> days) {}
    record Weekly(long staffId, int weekday, String start, String end, int breakMinutes) {}

    @GetMapping("/patterns")
    public List<Weekly> patterns() {
        return db.query("SELECT * FROM weekly_patterns ORDER BY staff_id, weekday", (r,i) ->
            new Weekly(r.getLong("staff_id"),r.getInt("weekday"),r.getObject("start_time",LocalTime.class).format(CLOCK),
                r.getObject("end_time",LocalTime.class).format(CLOCK),r.getInt("break_minutes")));
    }

    @PutMapping("/patterns/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void replacePattern(@PathVariable long id, @Valid @RequestBody PatternInput input) {
        currentWage(id);
        var days = new TreeMap<Integer,PatternDay>();
        for (var day : input.days()) {
            if (days.put(day.weekday(),day)!=null || day.breakMinutes()>=duration(day.start(),day.end()))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"요일 중복과 휴게시간을 확인해 주세요.");
        }
        for (var day : days.values()) {
            var next = days.get((day.weekday()+1)%7);
            if (next!=null && day.end().compareTo(day.start())<=0 && day.end().compareTo(next.start())>0)
                throw new ResponseStatusException(HttpStatus.CONFLICT,"다음 날 근무와 시간이 겹칩니다.");
        }
        db.update("DELETE FROM weekly_patterns WHERE staff_id=?",id);
        for (var d : days.values()) {
            db.update("INSERT INTO weekly_patterns(staff_id,weekday,start_time,end_time,break_minutes) VALUES (?,?,?,?,?)",
                id,d.weekday(),LocalTime.parse(d.start()),LocalTime.parse(d.end()),d.breakMinutes());
        }
    }

    enum Action { UPDATE, DELETE }
    record Selection(@NotEmpty @Size(max=300) List<@NotNull Shift> rows, @NotNull Action action,
                     @Pattern(regexp=TIME) String start, @Pattern(regexp=TIME) String end,
                     @Min(0) @Max(1439) Integer breakMinutes) {}

    @PostMapping("/shifts/selection")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void applySelection(@Valid @RequestBody Selection input) {
        var rows = input.rows();
        var ids = rows.stream().map(Shift::id).toArray();
        String marks = String.join(",",Collections.nCopies(ids.length,"?"));
        String selected = "SELECT staff_id FROM shifts WHERE id IN ("+marks+")";
        db.queryForList("SELECT id FROM employees WHERE id IN ("+selected+") ORDER BY id FOR UPDATE",Long.class,ids);
        var current = db.query("SELECT "+SHIFT_FIELDS+" FROM shifts WHERE id IN ("+marks+") ORDER BY id FOR UPDATE", SHIFT, ids);
        if (!current.equals(rows.stream().sorted(Comparator.comparingLong(Shift::id)).toList()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"일정이 변경되었습니다. 새로고침 후 다시 선택해 주세요.");
        if (input.action()==Action.DELETE) {
            db.update("DELETE FROM shifts WHERE id IN ("+marks+")",ids);
            return;
        }
        if (input.start()==null || input.end()==null || input.breakMinutes()==null ||
            input.breakMinutes()>=duration(input.start(),input.end()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"근무시간과 휴게시간을 확인해 주세요.");
        var args = new ArrayList<Object>(List.of(LocalTime.parse(input.start()),LocalTime.parse(input.end()),input.breakMinutes()));
        Collections.addAll(args,ids);
        db.update("UPDATE shifts SET start_time=?,end_time=?,break_minutes=? WHERE id IN ("+marks+")",args.toArray());
        // Check the final set together, including neighbouring overnight shifts. A conflict rolls back every update.
        if (Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM effective_work a JOIN effective_work b
              ON a.staff_id=b.staff_id AND a.shift_id<>b.shift_id
             AND a.actual_start<b.actual_end AND a.actual_end>b.actual_start
             WHERE a.shift_id IN (
            """ + marks + "))", Boolean.class,ids)))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"변경 후 겹치는 근무가 있습니다. 저장하지 않았습니다.");
    }

    record Grade(long id, String name, int wage) {}
    record GradeInput(@NotBlank @Size(max = 30) String name, @NotNull @Positive Integer wage) {}
    private static final RowMapper<Grade> GRADE = (rs, i) ->
        new Grade(rs.getLong("id"), rs.getString("name"), rs.getInt("wage"));

    @GetMapping("/grades")
    public List<Grade> grades() {
        return db.query("SELECT id, name, wage FROM pay_grades ORDER BY id", GRADE);
    }

    @PostMapping("/grades")
    @ResponseStatus(HttpStatus.CREATED)
    public Grade createGrade(@Valid @RequestBody GradeInput input) {
        return saveGrade(null, input);
    }

    @PutMapping("/grades/{id}")
    public Grade updateGrade(@PathVariable long id, @Valid @RequestBody GradeInput input) {
        return saveGrade(id, input);
    }

    private Grade saveGrade(Long id, GradeInput input) {
        try {
            if (id == null) {
                return db.queryForObject("INSERT INTO pay_grades(name, wage) VALUES (?, ?) RETURNING id, name, wage",
                    GRADE, input.name().strip(), input.wage());
            }
            return required(db.query("UPDATE pay_grades SET name = ?, wage = ? WHERE id = ? RETURNING id, name, wage",
                GRADE, input.name().strip(), input.wage(), id), "직급을 찾을 수 없습니다.");
        } catch (org.springframework.dao.DuplicateKeyException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 등록된 직급 이름입니다.");
        }
    }

    private int employeeWage(EmployeeInput input) {
        if (input.gradeId() != null) {
            int standard = required(db.queryForList("SELECT wage FROM pay_grades WHERE id = ? FOR SHARE",
                Integer.class, input.gradeId()), "직급을 찾을 수 없습니다.");
            return input.wage() == null ? standard : input.wage();
        }
        if (input.wage() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "시급을 입력해 주세요.");
        }
        return input.wage();
    }

    @GetMapping("/staff")
    public List<Employee> employees() {
        return db.query("SELECT * FROM employee_profile ORDER BY id", EMPLOYEE);
    }

    @PostMapping("/staff")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Employee createEmployee(@Valid @RequestBody EmployeeInput input) {
        long id = db.queryForObject("INSERT INTO employees(name, wage, grade_id, hired_on) VALUES (?, ?, ?, ?) RETURNING id",
            Long.class, input.name().strip(), employeeWage(input), input.gradeId(), input.hiredOn());
        Employee person = profile(id);
        access.register(person.id(), person.name());
        InitialShift s = input.schedule();
        if (s != null && s.dates() != null) {
            createBatch(new Batch(s.dates().stream().map(day ->
                new ShiftInput(person.id(), day, s.start(), s.end(), s.breakMinutes(), false)).toList()));
        } else if (s != null) createShifts(new ShiftInput(person.id(), s.date(), s.start(), s.end(), s.breakMinutes(), s.repeat()));
        return person;
    }

    @PutMapping("/staff/{id}")
    @Transactional
    public Employee updateEmployee(@PathVariable long id, @Valid @RequestBody EmployeeInput input) {
        currentWage(id); // Lock before reading rates, shifts and employment history.
        Employee before = profile(id);
        int wage = employeeWage(input);
        if (input.wageFrom() == null && wage != before.wage())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "시급 적용 시작일을 지정해 주세요. 현재 시급이 변경됐다면 새로고침해 주세요.");
        LocalDate hire = input.hiredOn() == null ? before.hiredOn() : input.hiredOn();
        if (hire != null && Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM staff_history WHERE staff_id=? AND effective_on<?)", Boolean.class,id,hire)))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "입사일 이전의 변경 이력이 있습니다.");
        db.update("UPDATE employees SET name=?, grade_id=?, hired_on=? WHERE id=?",
            input.name().strip(), input.gradeId(), hire, id);
        checkEmployment(id);
        if (input.wageFrom() != null) {
            LocalDate from = input.wageFrom();
            if (hire != null && from.isBefore(hire))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입사일 이전에는 시급을 적용할 수 없습니다.");
            db.update("""
                INSERT INTO staff_history(staff_id,kind,effective_on,wage,prior_wage)
                VALUES (?,'WAGE',?,?,staff_rate(?,?))
                """,id,from,wage,id,from);
            db.update("""
                UPDATE shifts SET wage=? WHERE staff_id=? AND work_date>=? AND wage<>?
                AND work_date < COALESCE((SELECT min(effective_on) FROM staff_history
                    WHERE staff_id=? AND kind='WAGE' AND effective_on>?), 'infinity'::date)
                """,wage,id,from,wage,id,from);
        }
        Employee person = profile(id);
        access.rename(id,person.name());
        return person;
    }

    private Employee profile(long id) {
        return required(db.query("SELECT * FROM employee_profile WHERE id=?", EMPLOYEE,id), "직원을 찾을 수 없습니다.");
    }

    private void checkEmployment(long id) {
        var conflict = db.queryForList("""
            SELECT work_date FROM shifts WHERE staff_id=? AND staff_status(staff_id,work_date)<>'ACTIVE'
            ORDER BY work_date LIMIT 1
            """, LocalDate.class,id);
        if (!conflict.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT,
            conflict.get(0)+" 근무가 재직 기간 밖에 있습니다. 일정을 먼저 확인해 주세요.");
    }

    enum Employment { ACTIVE, LEAVE, LEFT }
    record EmploymentInput(@NotNull Employment status, @NotNull LocalDate effectiveOn) {}
    record History(long id, long staffId, String kind, LocalDate effectiveOn, Integer priorWage, Integer wage) {}

    @GetMapping("/staff-history")
    public List<History> history() {
        return db.query("SELECT * FROM staff_history ORDER BY effective_on DESC, id DESC", (r,i) ->
            new History(r.getLong("id"), r.getLong("staff_id"), r.getString("kind"),
                r.getObject("effective_on", LocalDate.class), r.getObject("prior_wage",Integer.class),
                r.getObject("wage",Integer.class)));
    }

    @PostMapping("/staff/{id}/employment")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void employment(@PathVariable long id, @Valid @RequestBody EmploymentInput input) {
        currentWage(id);
        LocalDate date = input.effectiveOn();
        String previous = db.queryForObject("SELECT staff_status(?,?)", String.class,id,date);
        if ("BEFORE".equals(previous) || input.status().name().equals(previous)
                || ("LEFT".equals(previous) && input.status()==Employment.LEAVE))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "해당 날짜의 재직 상태와 변경 내용을 확인해 주세요.");
        db.update("INSERT INTO staff_history(staff_id, kind, effective_on) VALUES (?,?,?)",id,input.status().name(),date);
        checkEmployment(id);
        db.update("UPDATE accounts SET password_version=password_version+1 WHERE employee_id=?",id);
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

    @PostMapping("/shifts/batch")
    @Transactional
    @ResponseStatus(HttpStatus.CREATED)
    public List<Shift> createBatch(@Valid @RequestBody Batch input) {
        var rows = input.rows();
        var ids = new TreeSet<Long>();
        var args = new ArrayList<Object>();
        for (var row : rows) {
            if (row.repeat()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "반복 일정은 날짜별로 입력해 주세요.");
            validateBreak(row);
            ids.add(row.staffId());
            args.addAll(List.of(row.staffId(), row.date(), LocalTime.parse(row.start()),
                LocalTime.parse(row.end()), row.breakMinutes()));
        }
        // Lock in the same order as single edits, then check the latest approved intervals.
        String marks = String.join(",", Collections.nCopies(ids.size(), "?"));
        var locked = db.queryForList("SELECT id FROM employees WHERE id IN (" + marks + ") ORDER BY id FOR UPDATE",
            Long.class, ids.toArray());
        if (locked.size() != ids.size())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "직원 목록이 변경되었습니다. 다시 확인해 주세요.");
        String values = String.join(",", Collections.nCopies(rows.size(), "(?::bigint,?::date,?::time,?::time,?::int)"));
        String incoming = "WITH incoming(staff_id,d,start_at,end_at,rest) AS (VALUES " + values + ") ";
        var conflict = db.queryForList(incoming + """
            , spans AS (
                SELECT staff_id, d+start_at AS a, d+end_at+
                    CASE WHEN end_at<=start_at THEN interval '1 day' ELSE interval '0' END AS b FROM incoming
            ), checked AS (
                SELECT *, lag(b) OVER (PARTITION BY staff_id ORDER BY a,b) AS previous_end FROM spans
            )
            SELECT e.name || ' · ' || to_char(s.a,'YYYY-MM-DD HH24:MI') FROM checked s
            JOIN employees e ON e.id=s.staff_id
            WHERE previous_end > a OR EXISTS (
                SELECT 1 FROM effective_work w WHERE w.staff_id=s.staff_id AND w.actual_start<s.b AND w.actual_end>s.a
            ) ORDER BY a LIMIT 1
            """,String.class,args.toArray());
        if (!conflict.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT,
            conflict.get(0) + " 근무 시간이 겹칩니다. 일괄 등록된 일정은 없습니다.");
        return db.query(incoming + """
            INSERT INTO shifts(staff_id, work_date, start_time, end_time, break_minutes, wage)
            SELECT staff_id,d,start_at,end_at,rest,e.wage FROM incoming JOIN employees e ON e.id=staff_id
            RETURNING
            """ + SHIFT_FIELDS, SHIFT, args.toArray());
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
            SELECT e.* FROM employee_profile e JOIN accounts a ON a.employee_id = e.id
            WHERE a.username = ? AND a.role = 'EMPLOYEE'
            """, EMPLOYEE, principal.getName()), "직원 계정을 찾을 수 없습니다.");
        var frozen = book.snapshot(month,person.id());
        if (frozen != null) return frozen.isEmpty() ? summarize(person,List.of(),null) : frozen.get(0);
        return summarize(person, settled(month, person.id()),month);
    }

    @GetMapping("/payroll")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<PayrollRow> payroll(@RequestParam YearMonth month) {
        var frozen = book.snapshot(month,null);
        if (frozen != null) return frozen;
        var entries = settled(month, null);
        Map<Long, List<PaidShift>> byEmployee = new HashMap<>();
        entries.forEach(shift -> byEmployee.computeIfAbsent(shift.staffId(), key -> new ArrayList<>()).add(shift));
        return employees().stream().map(person -> summarize(person, byEmployee.getOrDefault(person.id(), List.of()),month)).toList();
    }

    @GetMapping("/me/statement")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public PayrollBook.Personal statement(java.security.Principal principal, @RequestParam YearMonth month) {
        var row = personalPayroll(principal,month);
        return new PayrollBook.Personal(row, book.closedAt(month), ShiftPresetController.matching(db,row.entries()));
    }

    @GetMapping("/payroll/review")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public PayrollBook.Review review(@RequestParam YearMonth month) {
        return book.review(month,payroll(month));
    }

    @PostMapping("/payroll/weekly-holidays")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void saveHoliday(java.security.Principal principal,@RequestParam YearMonth month,
                            @Valid @RequestBody WeeklyHoliday.Request request) {
        book.lock();
        if (book.closedAt(month)!=null)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"확정된 달의 주휴수당은 변경할 수 없습니다.");
        if (!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT FROM employees WHERE id=?)",Boolean.class,request.staffId())))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"직원을 찾을 수 없습니다.");
        holidays.save(month,request,settled(month,request.staffId()),principal.getName());
    }

    @PostMapping("/payroll/close")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void closePayroll(java.security.Principal principal, @RequestParam YearMonth month,
                             @Valid @RequestBody PayrollBook.Close request) {
        book.lock();
        book.close(month,principal.getName(),request,review(month));
    }

    @PostMapping("/payroll/payment")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void payment(java.security.Principal principal, @RequestParam YearMonth month,
                        @Valid @RequestBody PayrollBook.PaymentRequest request) {
        book.lock();
        book.recordPayment(month,principal.getName(),request);
    }

    @PostMapping("/payroll/reopen")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void reopenPayroll(java.security.Principal principal, @RequestParam YearMonth month,
                              @Valid @RequestBody PayrollBook.Reopen request) {
        book.lock();
        book.reopen(month,principal.getName(),request);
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

    private PayrollRow summarize(Employee person, List<PaidShift> work, YearMonth month) {
        var holiday=month==null ? null : holidays.load(month,person.id(),work);
        return new PayrollRow(person, work, work.stream().mapToLong(PaidShift::minutes).sum(),
            work.stream().mapToLong(PaidShift::pay).sum() + (holiday==null ? 0 : holiday.amount()),holiday);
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
        return required(db.query("SELECT wage FROM employees WHERE id = ? FOR UPDATE", (rs,i) -> rs.getInt(1), id),
            "직원을 찾을 수 없습니다.");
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
