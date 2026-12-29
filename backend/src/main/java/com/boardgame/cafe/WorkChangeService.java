package com.boardgame.cafe;

import com.boardgame.cafe.WorkChangeController.Request;
import com.boardgame.cafe.WorkChangeController.Status;
import java.time.*;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.DataClassRowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class WorkChangeService {
    record Change(long id, long shiftId, String requestedBy, OffsetDateTime requestedAt,
                  Long baseApprovalId, LocalDateTime baseStart, LocalDateTime baseEnd,
                  int breakMinutes, int wage, LocalDateTime requestedStart, LocalDateTime requestedEnd,
                  String kind, String reason, String status, String decidedBy, OffsetDateTime decidedAt,
                  String decisionNote, int original, int proposed, int deltaMinutes, long deltaPay) {}

    private static final DataClassRowMapper<Change> ROW = new DataClassRowMapper<>(Change.class);
    private static final String SELECT = """
        SELECT c.*, original, proposed, proposed-original AS delta_minutes,
               (proposed::bigint*wage+30)/60 - (original::bigint*wage+30)/60 AS delta_pay
        FROM work_change_requests c
        CROSS JOIN LATERAL (
            SELECT (extract(epoch FROM requested_end-requested_start)/60)::int-break_minutes AS proposed,
                   (extract(epoch FROM base_end-base_start)/60)::int-break_minutes AS original
        ) minutes
        """;
    private final JdbcTemplate db;

    private final ApplicationEventPublisher events;

    WorkChangeService(JdbcTemplate db, ApplicationEventPublisher events) {
        this.db = db;
        this.events = events;
    }

    List<Change> list(String username, Status status) {
        return db.query(SELECT + """
            WHERE (?::text IS NULL OR requested_by=?) AND (?::text IS NULL OR status=?)
            ORDER BY id DESC
            """, ROW, username, username, status == null ? null : status.name(), status == null ? null : status.name());
    }

    @Transactional
    public Change submit(String actor, Request input) {
        for (LocalDateTime time : List.of(input.requestedStart(), input.requestedEnd())) {
            if (time.getSecond() != 0 || time.getNano() != 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "분 단위로 입력해 주세요.");
            }
        }
        Long id = db.queryForObject("SELECT request_change(?,?,?,?,?,?)", Long.class,
            actor, input.shiftId(), input.baseApprovalId(), input.requestedStart(),
            input.requestedEnd(), input.reason().strip());
        events.publishEvent(new WorkPush.Event(id, Status.PENDING));
        return db.queryForObject(SELECT + " WHERE id=?", ROW, id);
    }

    @Transactional
    public Change decide(String actor, long id, Status status, String note) {
        db.queryForObject("SELECT decide_change(?,?,?,?)", Object.class, actor, id, status.name(), note);
        if (status != Status.CANCELLED) events.publishEvent(new WorkPush.Event(id, status));
        return db.queryForObject(SELECT + " WHERE id=?", ROW, id);
    }
}
