package com.boardgame.cafe;

import com.boardgame.cafe.OperationsController.PayrollRow;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.time.YearMonth;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
class PayrollBook {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    PayrollBook(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record Revision(long id, Instant closedAt, String closedBy, Instant reopenedAt, String reopenedBy,
                    String reopenReason) {}
    record Payment(long id, long staffId, boolean paid, Instant recordedAt, String recordedBy, String reason) {}
    record PaymentRequest(@Positive long revision, @Positive long staffId, @NotNull Boolean paid,
                          @NotNull @PositiveOrZero Long previousId, @Size(max=300) String reason) {}
    record Review(List<PayrollRow> rows, List<Revision> revisions, int pending, int unfinished, List<Payment> payments) {
        boolean closed() { return !revisions.isEmpty() && revisions.get(0).reopenedAt() == null; }
        long revision() { return revisions.isEmpty() ? 0 : revisions.get(0).id(); }
    }
    record Close(@NotNull @PositiveOrZero Long revision, @NotNull List<PayrollRow> rows) {}
    record Reopen(@Positive long revision, @NotBlank @Size(max=300) String reason) {}
    record Personal(PayrollRow row, Instant closedAt, List<ShiftPresetController.Preset> presets) {}

    // Same key as guard_closed_payroll(). Read the current state in a subsequent
    // READ COMMITTED statement, after any in-flight schedule writers finish.
    void lock() {
        db.execute("SELECT pg_advisory_xact_lock(42170,10)");
    }

    List<PayrollRow> snapshot(YearMonth month, Long staffId) {
        var result = db.queryForList("""
            SELECT CASE WHEN ?::bigint IS NULL THEN statements
              ELSE (SELECT coalesce(jsonb_agg(item),'[]'::jsonb) FROM jsonb_array_elements(statements) item
                    WHERE (item->'person'->>'id')::bigint=?) END::text
            FROM payroll_closings WHERE period=? AND reopened_at IS NULL
            """, String.class, staffId, staffId, month.atDay(1));
        if (result.isEmpty()) return null;
        try {
            return json.readValue(result.get(0), new TypeReference<List<PayrollRow>>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot read payroll snapshot", e);
        }
    }

    Instant closedAt(YearMonth month) {
        return db.query("SELECT closed_at FROM payroll_closings WHERE period=? AND reopened_at IS NULL",
            (rs,i) -> rs.getTimestamp(1).toInstant(), month.atDay(1)).stream().findFirst().orElse(null);
    }

    Review review(YearMonth month, List<PayrollRow> rows) {
        var revisions = db.query("""
            SELECT id,closed_at,closed_by,reopened_at,reopened_by,reopen_reason
            FROM payroll_closings WHERE period=? ORDER BY id DESC
            """, (r,i) -> new Revision(r.getLong(1),r.getTimestamp(2).toInstant(),r.getString(3),
                r.getTimestamp(4)==null ? null : r.getTimestamp(4).toInstant(),r.getString(5),r.getString(6)),
            month.atDay(1));
        var payments = revisions.isEmpty() || revisions.get(0).reopenedAt()!=null
            ? List.<Payment>of() : payments(revisions.get(0).id());
        return db.queryForObject("""
            SELECT count(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM work_change_requests r WHERE r.shift_id=w.shift_id AND r.status='PENDING')),
                count(*) FILTER (WHERE actual_end>(now() AT TIME ZONE 'Asia/Seoul'))
            FROM effective_work w WHERE work_date>=? AND work_date<?
            """, (r,i) -> new Review(rows,revisions,r.getInt(1),r.getInt(2),payments),
            month.atDay(1),month.plusMonths(1).atDay(1));
    }

    void close(YearMonth month, String actor, Close request, Review current) {
        if (current.closed()) throw conflict("이미 확정된 급여입니다.");
        if (current.pending()>0) throw conflict("승인 대기 중인 근무 변경을 먼저 검토해 주세요.");
        if (current.unfinished()>0) throw conflict("아직 끝나지 않은 근무가 있습니다.");
        if (current.rows().stream().anyMatch(row -> (!row.entries().isEmpty() || row.holiday()!=null)
                && (row.holiday()==null || !row.holiday().ready())))
            throw conflict("직원별 주휴수당 검토를 완료해 주세요.");
        if (current.rows().stream().allMatch(row -> row.entries().isEmpty() && row.pay()==0))
            throw conflict("근무 기록이 없는 달은 확정할 수 없습니다.");
        if (current.revision()!=request.revision() || !current.rows().equals(request.rows()))
            throw conflict("검토한 내용이 변경되었습니다. 새로고침 후 다시 확인해 주세요.");
        try {
            db.update("INSERT INTO payroll_closings(period,closed_by,statements) VALUES (?,?,?::jsonb)",
                month.atDay(1),actor,json.writeValueAsString(current.rows()));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot save payroll snapshot", e);
        }
    }

    private List<Payment> payments(long revision) {
        return db.query("""
            SELECT id,staff_id,paid,recorded_at,recorded_by,reason
            FROM payroll_payment_events WHERE closing_id=? ORDER BY id DESC
            """, (r,i) -> new Payment(r.getLong(1),r.getLong(2),r.getBoolean(3),
                r.getTimestamp(4).toInstant(),r.getString(5),r.getString(6)), revision);
    }

    // Caller holds the same transaction lock as close/reopen.
    void recordPayment(YearMonth month, String actor, PaymentRequest request) {
        var active = db.queryForObject("""
            SELECT EXISTS (SELECT FROM payroll_closings c, jsonb_array_elements(c.statements) item
              WHERE c.id=? AND c.period=? AND c.reopened_at IS NULL
              AND (item->'person'->>'id')::bigint=? AND (item->>'pay')::bigint>0)
            """, Boolean.class, request.revision(),month.atDay(1),request.staffId());
        if (!Boolean.TRUE.equals(active)) throw conflict("해당 직원의 확정된 급여가 없습니다.");
        var last = payments(request.revision()).stream().filter(p->p.staffId()==request.staffId()).findFirst();
        if (!last.map(Payment::id).orElse(0L).equals(request.previousId()) ||
            last.map(Payment::paid).orElse(false).equals(request.paid()))
            throw conflict("지급 상태가 변경되었습니다. 새로고침 후 확인해 주세요.");
        if (!request.paid() && (request.reason()==null || request.reason().isBlank()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"지급 기록 취소 사유를 입력하세요.");
        db.update("""
            INSERT INTO payroll_payment_events(closing_id,staff_id,paid,recorded_by,reason)
            VALUES (?,?,?,?,?)
            """,request.revision(),request.staffId(),request.paid(),actor,
            request.paid() ? null : request.reason().strip());
    }

    void reopen(YearMonth month, String actor, Reopen request) {
        if (Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT FROM (
                SELECT DISTINCT ON (staff_id) paid FROM payroll_payment_events
                WHERE closing_id=? ORDER BY staff_id,id DESC
            ) latest WHERE paid)
            """, Boolean.class, request.revision())))
            throw conflict("지급 완료 기록이 있습니다. 지급 기록을 먼저 확인해 주세요.");

        int count = db.update("""
            UPDATE payroll_closings SET reopened_at=clock_timestamp(), reopened_by=?, reopen_reason=?
            WHERE period=? AND id=? AND reopened_at IS NULL
            """,actor,request.reason().strip(),month.atDay(1),request.revision());
        if (count!=1) throw conflict("확정 상태가 변경되었습니다. 새로고침 후 다시 확인해 주세요.");
    }

    private static ResponseStatusException conflict(String detail) {
        return new ResponseStatusException(HttpStatus.CONFLICT,detail);
    }
}
