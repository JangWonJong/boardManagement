package com.boardgame.cafe;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Set;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.filter.OncePerRequestFilter;

// Bounded, process-local monitoring keeps working even when the database fails.
@RestController
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
class ApiMonitor extends OncePerRequestFilter {
    private static final Set<String> areas=Set.of("staff","shifts","payroll","work-changes","me",
        "login","session","suggestions","developer","activity","grades","patterns","shift-presets");
    private final Instant startedAt=Instant.now();
    private final ArrayDeque<Failure> recent=new ArrayDeque<>();
    private long requests, failures;
    record Failure(Instant at, String area, int status) {}
    record Health(Instant startedAt,long requests,long failures,List<Failure> recent) {}

    @GetMapping("/api/v1/developer/health")
    synchronized Health health() {
        return new Health(startedAt,requests,failures,List.copyOf(recent));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain)
            throws ServletException, IOException {
        String path=request.getRequestURI();
        if (!path.startsWith("/api/v1/")) {
            chain.doFilter(request,response);
            return;
        }
        int status=500;
        try {
            chain.doFilter(request,response);
            status=response.getStatus();
        } finally {
            recordResult(path,status);
        }
    }

    private synchronized void recordResult(String path,int status) {
        requests++;
        if (status<500) return;
        String area=path.substring("/api/v1/".length()).split("/",2)[0];
        if (!areas.contains(area)) area="other";
        failures++;
        if (recent.size()==20) recent.removeLast();
        recent.addFirst(new Failure(Instant.now(),area,status));
        LoggerFactory.getLogger(ApiMonitor.class).warn("API failure area={} status={}",area,status);
    }
}
