package com.boardgame.cafe;

import java.time.Instant;
import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/suggestions")
class SuggestionController {
    private final JdbcTemplate db;

    private final SuggestionNotifications notifications;

    SuggestionController(JdbcTemplate db, SuggestionNotifications notifications) {
        this.db = db;
        this.notifications = notifications;
    }

    enum Category { IMPROVEMENT, BUG, IDEA }
    enum Status { OPEN, REVIEWING, DONE }
    record Draft(@NotNull Category category, @NotBlank @Size(max=80) String title,
                 @NotBlank @Size(max=1500) String body) {}
    record Change(@NotNull Status previous, @NotNull Status status) {}
    record Post(long id, String category, String title, String body, String status,
                String author, Instant createdAt) {}

    @GetMapping
    List<Post> list(Authentication user) {
        boolean owner = user.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_OWNER"));
        boolean developer = user.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_DEVELOPER"));
        return db.query("""
            SELECT s.id, s.category, s.title, s.body, s.status, s.created_at,
                   CASE WHEN s.author_role='OWNER' THEN '사장님'
                        WHEN ? THEN '직원' ELSE COALESCE(a.login_name, '직원') END AS display_name
            FROM suggestions s LEFT JOIN accounts a ON a.username=s.author
            WHERE ? OR s.author=?
            ORDER BY s.id DESC
            """, (rs, i) -> new Post(rs.getLong("id"), rs.getString("category"),
                rs.getString("title"), rs.getString("body"), rs.getString("status"),
                rs.getString("display_name"), rs.getTimestamp("created_at").toInstant()),
            developer, owner || developer, user.getName());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public long create(Authentication user, @Valid @RequestBody Draft draft) {
        long id = db.queryForObject("""
            INSERT INTO suggestions(author, author_role, category, title, body)
            SELECT username, role, ?, ?, ? FROM accounts WHERE username=? RETURNING id
            """, Long.class, draft.category().name(), draft.title().strip(), draft.body().strip(), user.getName());
        notifications.enqueue(id);
        return id;
    }

    @PostMapping("/{id}/status")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void change(@PathVariable long id, @Valid @RequestBody Change change) {
        int updated = db.update("UPDATE suggestions SET status=? WHERE id=? AND status=?",
            change.status().name(), id, change.previous().name());
        if (updated == 0) throw new ResponseStatusException(HttpStatus.CONFLICT,
            "이미 변경된 건의입니다. 새로고침 후 다시 확인해 주세요.");
    }
}
