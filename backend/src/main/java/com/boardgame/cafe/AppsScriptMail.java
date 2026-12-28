package com.boardgame.cafe;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class AppsScriptMail {
    private static final Logger log = LoggerFactory.getLogger(AppsScriptMail.class);
    enum Result { SENT, RETRY, FAILED }
    private final String key;
    private final URI endpoint;
    private final ObjectMapper mapper;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    AppsScriptMail(ObjectMapper mapper, @Value("${BOARDGAME_MAIL_SECRET:}") String key,
                   @Value("${BOARDGAME_MAIL_URL:}") String url,
                   @Value("${boardgame.mail.test-port:0}") int testPort) {
        this.mapper = mapper;
        this.key = key.strip();
        if (testPort != 0 && !"test-only".equals(this.key)) throw new IllegalArgumentException("Invalid mail test key");
        if (testPort != 0) {
            endpoint = URI.create("http://127.0.0.1:" + testPort + "/exec");
        } else if (this.key.length()>=32 && url.strip().matches("https://script[.]google[.]com/macros/s/[a-zA-Z0-9_-]+/exec")) {
            endpoint = URI.create(url.strip());
        } else {
            endpoint = null;
        }
    }

    boolean configured() { return endpoint != null; }

    Result send(SuggestionNotifications.Delivery job) {
        if (!configured()) return Result.FAILED;
        String message = job.id()+"|"+job.category()+"|"+job.key()+"|"+Instant.now().getEpochSecond();
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));
            String signature = Base64.getEncoder().encodeToString(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
            byte[] payload = mapper.writeValueAsBytes(Map.of("message",message,"signature",signature));
            var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(18))
                .header("Content-Type","application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(payload)).build();
            var response = client.send(request,HttpResponse.BodyHandlers.ofString());
            // ContentService publishes the response at a single-use URL. Never replay the POST.
            if (response.statusCode()==302 || response.statusCode()==303) {
                URI target = URI.create(response.headers().firstValue("location").orElse(""));
                if (!"https".equals(target.getScheme()) || !"script.googleusercontent.com".equals(target.getHost())
                        || target.getUserInfo()!=null || target.getPort()!=-1) {
                    log.warn("Mail response redirect refused (Google sign-in required: {})",
                        "accounts.google.com".equals(target.getHost()));
                    return Result.FAILED;
                }
                response = client.send(HttpRequest.newBuilder(target).timeout(Duration.ofSeconds(8)).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            }
            int status = response.statusCode();
            if (status==200 && response.body().strip().equals("sent:"+job.key())) return Result.SENT;
            // Never log request data, the one-use redirect URL or arbitrary response content.
            String reason = switch (response.body().strip()) {
                case "denied" -> "denied";
                case "quota" -> "quota";
                case "retry" -> "retry";
                default -> "unexpected";
            };
            log.warn("Mail response HTTP {} ({})", status, reason);
            return status==408 || status==429 || status>=500 ||
                (status==200 && reason.equals("retry")) ? Result.RETRY : Result.FAILED;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return Result.RETRY;
        } catch (IOException ex) {
            return Result.RETRY;
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            return Result.FAILED;
        }
    }
}
