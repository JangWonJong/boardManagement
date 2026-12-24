package com.boardgame.cafe;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/shift-presets")
public class ShiftPresetController {
    private final JdbcTemplate db;
    private static final String CLOCK = "(?:[01][0-9]|2[0-3]):[0-5][0-9]";
    private static final DateTimeFormatter FORMAT = DateTimeFormatter.ofPattern("HH:mm");

    public ShiftPresetController(JdbcTemplate db) { this.db = db; }

    record Preset(Long id, @NotBlank @Size(max=30) String name,
                  @Min(1) @Max(127) Integer dayMask,
                  @Pattern(regexp=CLOCK) String start, @Pattern(regexp=CLOCK) String end,
                  @Min(0) @Max(1439) Integer breakMinutes) {}

    private static final RowMapper<Preset> ROW = (rs, i) -> {
        Integer mask = rs.getObject("day_mask", Integer.class);
        return new Preset(rs.getLong("id"), rs.getString("name"), mask,
            mask == null ? rs.getObject("start_time", LocalTime.class).format(FORMAT) : null,
            mask == null ? rs.getObject("end_time", LocalTime.class).format(FORMAT) : null,
            rs.getObject("break_minutes", Integer.class));
    };

    // Only return time labels matching this employee's own shifts.
    static List<Preset> matching(JdbcTemplate db, List<OperationsController.PaidShift> shifts) {
        if (shifts.isEmpty()) return List.of();
        return db.query("SELECT * FROM shift_presets WHERE day_mask IS NULL ORDER BY id", ROW)
            .stream().filter(p -> shifts.stream().anyMatch(s -> s.start().equals(p.start())
                && s.end().equals(p.end()) && s.breakMinutes() == p.breakMinutes())).toList();
    }

    @GetMapping
    public List<Preset> list() {
        return db.query("SELECT * FROM shift_presets ORDER BY id", ROW);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Preset create(@Valid @RequestBody Preset input) { return save(null, input); }

    @PutMapping("/{id}")
    public Preset update(@PathVariable long id, @Valid @RequestBody Preset input) {
        return save(id, input);
    }

    private Preset save(Long id, Preset input) {
        boolean days = input.dayMask() != null;
        if (days ? input.start() != null || input.end() != null || input.breakMinutes() != null
                 : input.start() == null || input.end() == null || input.breakMinutes() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "요일 또는 근무시간 중 하나를 설정해 주세요.");
        }
        LocalTime start = days ? null : LocalTime.parse(input.start());
        LocalTime end = days ? null : LocalTime.parse(input.end());
        if (!days) {
            int minutes = (end.toSecondOfDay() - start.toSecondOfDay()) / 60;
            if (input.breakMinutes() >= (minutes <= 0 ? minutes + 1440 : minutes))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "휴게시간은 근무시간보다 짧아야 합니다.");
        }
        try {
            if (id == null) {
                return db.queryForObject("""
                    INSERT INTO shift_presets(name, day_mask, start_time, end_time, break_minutes)
                    VALUES (?, ?, ?, ?, ?) RETURNING *
                    """, ROW, input.name().strip(), input.dayMask(), start, end, input.breakMinutes());
            }
            return db.query("""
                UPDATE shift_presets SET name=?, day_mask=?, start_time=?, end_time=?, break_minutes=?
                WHERE id=? AND (day_mask IS NOT NULL)=? RETURNING *
                """, ROW, input.name().strip(), input.dayMask(), start, end, input.breakMinutes(), id, days)
                .stream().findFirst().orElseThrow(ShiftPresetController::missing);
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "같은 이름이 있습니다. 다른 이름을 입력해 주세요.");
        }
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long id) {
        if (db.update("DELETE FROM shift_presets WHERE id=?", id) == 0) throw missing();
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "저장한 설정을 찾을 수 없습니다.");
    }
}
