package com.boardgame.cafe;

import java.nio.charset.StandardCharsets;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/developer")
class DeveloperAccess {
    private static final Logger log = LoggerFactory.getLogger(DeveloperAccess.class);
    private final JdbcTemplate db;
    private final SuggestionNotifications notifications;

    DeveloperAccess(JdbcTemplate db, SuggestionNotifications notifications) {
        this.db = db;
        this.notifications = notifications;
    }

    // Provision once. A redeploy must never undo a password changed in the application.
    @Bean
    ApplicationRunner provisionDeveloper(BCryptPasswordEncoder encoder,
            @Value("${BOARDGAME_DEVELOPER_ID:developer}") String login,
            @Value("${BOARDGAME_DEVELOPER_PASSWORD:}") String password) {
        return args -> {
            if (password.isBlank()) return;
            if (!login.matches("[a-zA-Z0-9_.-]{3,30}") || password.strip().length() < 14 ||
                    password.getBytes(StandardCharsets.UTF_8).length > 72) {
                // A provisioning error must never disable the store or weaken the password rules.
                log.error("Developer provisioning skipped: invalid login or password length");
                return;
            }
            db.update("""
                INSERT INTO accounts(username,role,password_hash)
                VALUES (?,'DEVELOPER',?) ON CONFLICT DO NOTHING
                """, login, encoder.encode(password));
            if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM accounts WHERE username=? AND role='DEVELOPER')
                """, Boolean.class,login))) {
                log.error("Developer provisioning skipped: login already in use");
            }
        };
    }

    record MailInfo(boolean configured, long pending, long failed, long sent) {}

    @GetMapping("/mail")
    MailInfo mail() {
        return db.queryForObject("""
            SELECT count(*) FILTER (WHERE sent_at IS NULL AND failed_at IS NULL),
                   count(failed_at), count(sent_at) FROM suggestion_mail
            """, (rs,i) -> new MailInfo(notifications.configured(),rs.getLong(1),rs.getLong(2),rs.getLong(3)));
    }
}
