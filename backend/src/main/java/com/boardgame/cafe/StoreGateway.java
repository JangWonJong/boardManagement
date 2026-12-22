package com.boardgame.cafe;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Profile("hosted")
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class StoreGateway extends OncePerRequestFilter {
    private final byte[] key;

    StoreGateway(@Value("${BOARDGAME_GATEWAY_SECRET}") String secret) {
        if (secret.strip().length() < 32) throw new IllegalArgumentException("Invalid gateway configuration");
        key = secret.getBytes(StandardCharsets.UTF_8);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws IOException, ServletException {
        String supplied = request.getHeader("X-Store-Gateway");
        if (supplied == null || !MessageDigest.isEqual(key, supplied.getBytes(StandardCharsets.UTF_8))) {
            response.setStatus(403);
            return;
        }
        chain.doFilter(request, response);
    }
}
