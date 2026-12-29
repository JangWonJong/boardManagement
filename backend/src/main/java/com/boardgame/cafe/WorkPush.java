package com.boardgame.cafe;

import com.boardgame.cafe.WorkChangeController.Status;
import jakarta.annotation.PreDestroy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.net.http.HttpClient;
import java.security.*;
import java.time.Duration;
import java.util.Base64;
import java.util.concurrent.*;
import nl.martijndwars.webpush.*;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/push")
class WorkPush {
    record Event(long id, Status status) {}
    record Device(@NotBlank @Size(max=1800) String endpoint,
                  @NotNull @Pattern(regexp="[A-Za-z0-9_-]{87}") String p256dh,
                  @NotNull @Pattern(regexp="[A-Za-z0-9_-]{22}") String auth) {}
    record Settings(String publicKey, boolean enabled) {}
    record Address(@NotBlank @Size(max=1800) String endpoint) {}

    private final JdbcTemplate db;
    private final PushService sender;
    private final String publicKey;
    private final int testPort;
    private final ThreadPoolExecutor queue = new ThreadPoolExecutor(1,1,30,TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(128), r -> new Thread(r,"work-push"));
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(WorkPush.class);

    WorkPush(JdbcTemplate db, @Value("${BOARDGAME_VAPID_PRIVATE_KEY:}") String secret,
             @Value("${boardgame.push.test-port:0}") int testPort,
             @Value("${spring.datasource.url}") String jdbcUrl) throws GeneralSecurityException {
        this.db = db;
        if (testPort != 0 && !jdbcUrl.startsWith("jdbc:postgresql://127.0.0.1:54329/boardgame?currentSchema=api_test_"))
            throw new IllegalArgumentException("Push test requires isolated schema");
        this.testPort = testPort;
        if (secret.isBlank()) {
            sender = null;
            publicKey = null;
            return;
        }
        Security.addProvider(new BouncyCastleProvider());
        var key = (org.bouncycastle.jce.interfaces.ECPrivateKey)Utils.loadPrivateKey(secret.strip());
        var pub = Utils.loadPublicKey(key);
        publicKey = Base64.getUrlEncoder().withoutPadding().encodeToString(Utils.encode(pub));
        sender = PushService.builder().withVapidKeyPair(new KeyPair(pub,key))
            .withVapidSubject("https://boardmanagement.netlify.app/app/")
            .withHttpClient(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
                .followRedirects(HttpClient.Redirect.NEVER).build()).build();
    }

    @PreDestroy void shutdown() { queue.shutdownNow(); }

    @PostMapping("/settings")
    Settings settings(Principal user, @RequestBody(required=false) @Valid Address device) {
        boolean enabled = device != null && Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM work_push_devices d JOIN accounts a USING(username,password_version)
                          WHERE username=? AND endpoint=?)
            """, Boolean.class,user.getName(),device.endpoint()));
        return new Settings(publicKey, enabled && sender != null);
    }

    // Only contact browser push providers. Never forward requests to an arbitrary client URL.
    private boolean allowed(URI uri) {
        if (testPort != 0) return uri.toString().matches("http://127[.]0[.]0[.]1:"+testPort+"/push/[a-z]+");
        if (!"https".equals(uri.getScheme()) || uri.getPort()!=-1 || uri.getUserInfo()!=null ||
            uri.getHost()==null || uri.getFragment()!=null || uri.getRawPath().length()<2 ||
            !uri.toASCIIString().equals(uri.toString())) return false;
        return switch (uri.getHost()) {
            case "web.push.apple.com" -> true;
            case "fcm.googleapis.com" -> uri.getPath().startsWith("/fcm/send/") || uri.getPath().startsWith("/wp/");
            case "updates.push.services.mozilla.com" -> uri.getPath().startsWith("/wpush/");
            default -> uri.getHost().matches("[a-z0-9-]+[.]notify[.]windows[.]com");
        };
    }

    @PostMapping("/subscribe")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void subscribe(Principal user, @Valid @RequestBody Device device) {
        if (sender==null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        try {
            if (!allowed(URI.create(device.endpoint())) || Base64.getUrlDecoder().decode(device.p256dh())[0]!=4)
                throw new IllegalArgumentException();
            Utils.loadPublicKey(device.p256dh());
        } catch (Exception invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "알림 구독 정보를 확인해 주세요.");
        }
        db.queryForObject("SELECT username FROM accounts WHERE username=? FOR UPDATE",String.class,user.getName());
        db.update("""
            DELETE FROM work_push_devices d USING accounts a
            WHERE d.username=? AND a.username=d.username AND d.password_version<>a.password_version
            """,user.getName());
        if (db.queryForObject("SELECT count(*) FROM work_push_devices WHERE username=? AND endpoint<>?",
                Integer.class,user.getName(),device.endpoint())>=10)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"등록 가능한 기기 수를 초과했어요.");
        int saved = db.update("""
            INSERT INTO work_push_devices(endpoint,username,password_version,p256dh,auth)
            SELECT ?,username,password_version,?,? FROM accounts WHERE username=?
            ON CONFLICT(endpoint) DO UPDATE SET password_version=excluded.password_version, subscribed_at=now()
            WHERE work_push_devices.username=excluded.username AND work_push_devices.auth=excluded.auth
                AND work_push_devices.p256dh=excluded.p256dh
            """,device.endpoint(),device.p256dh(),device.auth(),user.getName());
        if (saved!=1) throw new ResponseStatusException(HttpStatus.CONFLICT,"기기의 이전 알림을 해제하고 다시 켜 주세요.");
    }

    @PostMapping("/unsubscribe")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void unsubscribe(Principal user, @Valid @RequestBody Address device) {
        db.update("DELETE FROM work_push_devices WHERE endpoint=? AND username=?",device.endpoint(),user.getName());
    }

    @TransactionalEventListener
    void committed(Event event) {
        if (sender==null) return;
        try {
            queue.execute(() -> {
                try { deliver(event); }
                catch (RuntimeException ex) { log.warn("Could not load work push recipients"); }
            });
        } catch (RejectedExecutionException ex) { log.warn("Work push queue full"); }
    }

    private void deliver(Event event) {
        var devices = db.query("""
            SELECT d.endpoint,d.p256dh,d.auth FROM work_push_devices d
            JOIN accounts a USING(username,password_version)
            JOIN work_change_requests c ON c.id=? AND c.status=?
            WHERE (c.status='PENDING' AND a.role='OWNER')
              OR (c.status IN ('APPROVED','REJECTED') AND a.role='EMPLOYEE' AND a.username=c.requested_by
                  AND staff_status(a.employee_id,store_today())='ACTIVE')
            """, (rs,i)->new Device(rs.getString(1),rs.getString(2),rs.getString(3)),event.id(),event.status().name());
        for (var device : devices) {
            try {
                URI endpoint=URI.create(device.endpoint());
                if (!allowed(endpoint)) continue;
                var note=Notification.builder().endpoint(endpoint).userPublicKey(device.p256dh())
                    .userAuth(device.auth()).ttl(1800).payload(event.status().name()).build();
                int status=sender.sendAsync(note).get(8,TimeUnit.SECONDS).statusCode();
                if (status==404 || status==410)
                    db.update("DELETE FROM work_push_devices WHERE endpoint=? AND auth=?",device.endpoint(),device.auth());
                else if (status/100!=2) log.warn("Work push provider returned {}",status);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception ex) {
                log.warn("Work push failed ({})",ex.getClass().getSimpleName());
            }
        }
    }
}
