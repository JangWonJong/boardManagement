package com.boardgame.cafe;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
class AccountSecurity {
    private final JdbcTemplate db;

    AccountSecurity(JdbcTemplate db) { this.db = db; }

    @Bean
    BCryptPasswordEncoder encoder() {
        return new BCryptPasswordEncoder(12);
    }

    private static final class VersionedUser extends User {
        final int passwordVersion;
        VersionedUser(String name, String hash, String role, int version) {
            super(name,hash,org.springframework.security.core.authority.AuthorityUtils.createAuthorityList("ROLE_"+role));
            passwordVersion=version;
        }
    }

    @Bean
    UserDetailsService users(JdbcTemplate db, @Value("${server.address}") String bind,
                             @Value("${spring.datasource.url}") String url) {
        boolean local = bind.equals("127.0.0.1") &&
            url.equals("jdbc:postgresql://127.0.0.1:54329/boardgame");
        return name -> db.query("""
            SELECT username, password_hash, role, password_version FROM accounts
            WHERE COALESCE(login_name, username) = ? AND (NOT local_only OR ?) AND (role IN ('OWNER','DEVELOPER') OR staff_status(employee_id,store_today())='ACTIVE')
            """, (rs, i) -> new VersionedUser(rs.getString("username"),rs.getString("password_hash"),
                rs.getString("role"),rs.getInt("password_version")),
                name, local).stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Unknown user"));
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        http.addFilterBefore((request,response,chain) -> {
            var session = ((HttpServletRequest)request).getSession(false);
            var auth = SecurityContextHolder.getContext().getAuthentication();
            if (session != null && auth != null && auth.getPrincipal() instanceof UserDetails &&
                (!(session.getAttribute("passwordVersion") instanceof Integer version) ||
                !Boolean.TRUE.equals(db.queryForObject(
                    "SELECT EXISTS(SELECT 1 FROM accounts WHERE username=? AND password_version=? AND (role IN ('OWNER','DEVELOPER') OR staff_status(employee_id,store_today())='ACTIVE'))",
                    Boolean.class,auth.getName(),version)))) {
                session.invalidate();
                SecurityContextHolder.clearContext();
            }
            chain.doFilter(request,response);
        }, AuthorizationFilter.class);
        return http.authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.GET, "/api/v1/session").permitAll()
                .requestMatchers("/api/v1/push/**").hasAnyRole("OWNER", "EMPLOYEE")
                .requestMatchers(HttpMethod.GET, "/api/v1/suggestions").hasAnyRole("OWNER", "EMPLOYEE", "DEVELOPER")
                .requestMatchers(HttpMethod.POST, "/api/v1/suggestions/*/status").hasAnyRole("OWNER", "DEVELOPER")
                .requestMatchers(HttpMethod.POST, "/api/v1/developer/password").hasRole("DEVELOPER")
                .requestMatchers(HttpMethod.GET, "/api/v1/developer/mail").hasRole("DEVELOPER")
                .requestMatchers(HttpMethod.GET, "/api/v1/developer/health").hasRole("DEVELOPER")
                .requestMatchers(HttpMethod.POST, "/api/v1/suggestions").hasAnyRole("OWNER", "EMPLOYEE")
                .requestMatchers("/api/v1/me/**").hasRole("EMPLOYEE")
                .anyRequest().hasRole("OWNER"))
            .requestCache(cache -> cache.disable())
            .exceptionHandling(errors -> errors.authenticationEntryPoint((req, res, e) -> res.setStatus(401)))
            .formLogin(form -> form.loginPage("/api/v1/login")
                .successHandler((req, res, auth) -> {
                    var user = (VersionedUser) auth.getPrincipal();
                    req.getSession().setAttribute("passwordVersion",user.passwordVersion);
                    res.setStatus(204);
                })
                .failureHandler((req, res, ex) -> res.setStatus(401)))
            .logout(logout -> logout.logoutUrl("/api/v1/logout")
                .logoutSuccessHandler((req, res, auth) -> res.setStatus(204)))
            .build();
    }

    record SessionInfo(String username, String role, String csrf, boolean initialPassword) {}

    @GetMapping("/api/v1/session")
    SessionInfo session(Authentication auth, CsrfToken token) {
        if (auth == null) return new SessionInfo(null, null, token.getToken(),false);
        String role = auth.getAuthorities().iterator().next().getAuthority().substring("ROLE_".length());
        return db.queryForObject("SELECT COALESCE(login_name, username), initial_password FROM accounts WHERE username=?",
            (rs,i) -> new SessionInfo(rs.getString(1),role,token.getToken(),rs.getBoolean(2)),auth.getName());
    }
}
