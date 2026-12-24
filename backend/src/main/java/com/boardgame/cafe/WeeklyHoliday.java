package com.boardgame.cafe;

import com.boardgame.cafe.OperationsController.PaidShift;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
class WeeklyHoliday {
    enum Attendance { PENDING, ATTENDED, ABSENT, NO_WEEK }
    record Input(@NotNull LocalDate holiday, @NotNull LocalDate weekStart,
                 @Min(7) @Max(28) int periodDays, @Min(0) @Max(9600) int contractMinutes,
                 @Min(0) @Max(28) int ordinaryDays, @Positive int wage, @NotNull Attendance attendance) {}
    record Request(@Positive long staffId, @NotNull @PositiveOrZero Long previousId,
                   @NotNull List<@Valid @NotNull PaidShift> entries,
                   @NotNull @Size(min=4,max=5) List<@Valid @NotNull Input> weeks) {}
    record Week(Input input, String result, long amount) {}
    record Review(long id, List<Week> weeks, boolean stale) {
        boolean ready() {
            return !stale && weeks.stream().noneMatch(w -> w.result().equals("PENDING"));
        }
        long amount() { return stale ? 0 : weeks.stream().mapToLong(Week::amount).sum(); }
    }
    private final JdbcTemplate db;
    private final ObjectMapper json;

    WeeklyHoliday(JdbcTemplate db, ObjectMapper json) {
        this.db=db;
        this.json=json;
    }

    // Article 18(3), Enforcement Decree Article 30 and Annex 2.
    static Week calculate(Input w, LocalDate today) {
        if (w.attendance()==Attendance.PENDING) return new Week(w,"PENDING",0);
        if (w.attendance()==Attendance.NO_WEEK) return new Week(w,"NO_WEEK",0);
        if (w.weekStart().plusDays(6).isAfter(today))
            throw invalid("아직 끝나지 않은 주는 확인 대기로 남겨 주세요.");
        if (w.attendance()==Attendance.ABSENT) return new Week(w,"ABSENT",0);
        if (w.contractMinutes()==0 || w.ordinaryDays()==0 || w.ordinaryDays()>w.periodDays()
                || w.contractMinutes()>480*w.ordinaryDays() || w.contractMinutes()*7>2400*w.periodDays())
            throw invalid("소정근로시간과 통상근로자 소정근로일 수를 확인하세요. 일반적인 주 40시간·일 8시간 이내 근무만 지원합니다.");
        if (w.contractMinutes()*7 < 900*w.periodDays()) return new Week(w,"UNDER_15",0);
        // Do not round hours or minutes. Round fractional won up once per holiday.
        long divisor=60L*w.ordinaryDays();
        return new Week(w,"ELIGIBLE",((long)w.contractMinutes()*w.wage()+divisor-1)/divisor);
    }

    Review load(YearMonth month,long staffId,List<PaidShift> entries) {
        return db.query("""
            SELECT id, weeks::text, basis=?::jsonb AS matches FROM weekly_holiday_reviews
            WHERE period=? AND staff_id=? ORDER BY id DESC LIMIT 1
            """,(r,i)->{
                try {
                    return new Review(r.getLong(1),json.readValue(r.getString(2),new TypeReference<List<Week>>(){}),
                        !r.getBoolean(3));
                } catch(JsonProcessingException e) { throw new IllegalStateException(e); }
            },encode(entries),month.atDay(1),staffId).stream().findFirst().orElse(null);
    }

    void save(YearMonth month,Request req,List<PaidShift> entries,String actor) {
        var prev=load(month,req.staffId(),entries);
        if ((prev==null?0:prev.id())!=req.previousId() || !entries.equals(req.entries()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"근무 또는 주휴 검토가 변경됐습니다. 새로고침해 주세요.");
        var first=req.weeks().get(0);
        var expected=month.atDay(1).with(TemporalAdjusters.nextOrSame(first.holiday().getDayOfWeek()));
        var today=db.queryForObject("SELECT store_today()",LocalDate.class);
        List<Week> results=new ArrayList<>();
        for(var w:req.weeks()) {
            if (!expected.equals(w.holiday()) || !month.equals(YearMonth.from(expected)) ||
                w.weekStart().getDayOfWeek()!=first.weekStart().getDayOfWeek() ||
                expected.isBefore(w.weekStart()) || expected.isAfter(w.weekStart().plusDays(6)))
                throw invalid("주휴일과 주 시작일을 확인하세요.");
            results.add(calculate(w,today));
            expected=expected.plusWeeks(1);
        }
        if (month.equals(YearMonth.from(expected))) throw invalid("누락된 주휴일이 있습니다.");
        db.update("""
            INSERT INTO weekly_holiday_reviews(period,staff_id,reviewed_by,basis,weeks)
            VALUES (?,?,?,?::jsonb,?::jsonb)
            """,month.atDay(1),req.staffId(),actor,encode(entries),encode(results));
    }

    private String encode(Object value) {
        try { return json.writeValueAsString(value); }
        catch(JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);
    }
}
