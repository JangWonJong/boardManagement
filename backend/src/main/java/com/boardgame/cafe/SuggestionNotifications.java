package com.boardgame.cafe;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.*;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
class SuggestionNotifications {
    private static final Logger log = LoggerFactory.getLogger(SuggestionNotifications.class);
    private static final int MAX_ATTEMPTS = 4;
    private final JdbcTemplate db;
    private final AppsScriptMail mail;
    private final ApplicationEventPublisher events;
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();

    SuggestionNotifications(JdbcTemplate db, AppsScriptMail mail, ApplicationEventPublisher events) {
        this.db = db;
        this.mail = mail;
        this.events = events;
    }

    record Queued(long id) {}
    record Delivery(long id, String key, int attempt, String category) {}

    boolean configured() { return mail.configured(); }

    void enqueue(long id) {
        if (!configured()) return;
        db.update("INSERT INTO suggestion_mail(suggestion_id,delivery_key) VALUES (?,?)",id,UUID.randomUUID());
        events.publishEvent(new Queued(id));
    }

    @TransactionalEventListener
    void afterCommit(Queued event) {
        schedule(event.id(),0);
    }

    // Restore outstanding work after a restart without polling an idle serverless database.
    @EventListener(ApplicationReadyEvent.class)
    void resume() {
        if (!configured()) return;
        db.query("""
            SELECT suggestion_id,available_at FROM suggestion_mail
            WHERE sent_at IS NULL AND failed_at IS NULL
            """, rs -> {
                schedule(rs.getLong(1), rs.getTimestamp(2).getTime()-Instant.now().toEpochMilli());
            });
    }

    private void schedule(long id, long delayMillis) {
        if (worker.isShutdown()) return;
        worker.schedule(() -> {
            try { deliver(id); }
            catch (RuntimeException ex) {
                log.warn("Unable to process suggestion mail #{}; retrying",id);
                schedule(id,65000);
            }
        }, Math.max(0,delayMillis),TimeUnit.MILLISECONDS);
    }

    private void deliver(long id) {
        var claims = db.query("""
            UPDATE suggestion_mail m SET attempts=attempts+1,available_at=now()+interval '60 seconds'
            FROM suggestions s WHERE m.suggestion_id=? AND m.suggestion_id=s.id
              AND m.sent_at IS NULL AND m.failed_at IS NULL AND m.available_at<=now()
            RETURNING m.delivery_key,m.attempts,s.category
            """, (rs,i) -> new Delivery(id,rs.getString(1),rs.getInt(2),rs.getString(3)),id);
        if (claims.isEmpty()) {
            // Another worker may hold the lease, or the database clock may be slightly behind.
            if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM suggestion_mail WHERE suggestion_id=?
                  AND sent_at IS NULL AND failed_at IS NULL)
                """, Boolean.class,id))) schedule(id,5000);
            return;
        }
        Delivery job = claims.get(0);
        AppsScriptMail.Result result = job.attempt()>MAX_ATTEMPTS ? AppsScriptMail.Result.FAILED : mail.send(job);
        if (result == AppsScriptMail.Result.SENT) {
            db.update("UPDATE suggestion_mail SET sent_at=now() WHERE suggestion_id=? AND attempts=?",id,job.attempt());
        } else if (result == AppsScriptMail.Result.RETRY && job.attempt()<MAX_ATTEMPTS) {
            int seconds = 5 * (1 << (2*(job.attempt()-1)));
            db.update("""
                UPDATE suggestion_mail SET available_at=now() + ? * interval '1 second'
                WHERE suggestion_id=? AND attempts=?
                """,seconds,id,job.attempt());
            schedule(id,seconds*1000L);
        } else {
            db.update("UPDATE suggestion_mail SET failed_at=now() WHERE suggestion_id=? AND attempts=?",id,job.attempt());
            log.warn("Suggestion mail #{} was not accepted",id);
        }
    }

    @PreDestroy
    void stop() { worker.shutdownNow(); }
}
