package com.boardgame.cafe;

import java.time.YearMonth;
import java.util.List;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class ActivityController {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    ActivityController(JdbcTemplate db, ObjectMapper json) {
        this.db=db;
        this.json=json;
    }

    record Page(List<JsonNode> items, boolean more) {}

    @GetMapping("/api/v1/activity")
    Page history(@RequestParam YearMonth month, @RequestParam(defaultValue="0") long staffId,
                 @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="false") boolean payroll) {
        if (page<0 || staffId<0 || month.getYear()<1 || month.getYear()>9999)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        // Match month and person on the same side, including transfers across months.
        var rows = db.queryForList("""
            SELECT jsonb_build_object('kind',kind,'at',changed_at,'before',previous,'after',current_value)::text
            FROM store_activity
            WHERE (NOT ? OR kind IN ('WAGE','HOLIDAY','CLOSE','REOPEN','PAID','UNPAID','EXTEND','SHORTEN','UPDATE'))
              AND ((left(current_value->>'date',7)=? AND (?=0 OR (current_value->>'staffId')::bigint=?))
                OR (left(previous->>'date',7)=? AND (?=0 OR (previous->>'staffId')::bigint=?)))
            ORDER BY changed_at DESC,kind,id DESC,current_value->>'staffId'
            LIMIT 21 OFFSET ?
            """,String.class,payroll,month.toString(),staffId,staffId,month.toString(),staffId,staffId,20L*page);
        return new Page(rows.stream().limit(20).map(this::parse).toList(),rows.size()>20);
    }

    private JsonNode parse(String value) {
        try { return json.readTree(value); }
        catch (java.io.IOException ex) { throw new IllegalStateException(ex); }
    }
}
