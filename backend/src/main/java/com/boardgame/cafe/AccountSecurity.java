package com.boardgame.cafe;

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
    @Bean
    BCryptPasswordEncoder encoder() {
        return new BCryptPasswordEncoder(12);
    }

    @Bean
    UserDetailsService users(JdbcTemplate db, @Value("${server.address}") String bind,
                             @Value("${spring.datasource.url}") String url) {
        boolean local = bind.equals("127.0.0.1") &&
            url.equals("jdbc:postgresql://127.0.0.1:54329/boardgame");
        return name -> db.query("""
            SELECT username, password_hash, role FROM accounts
            WHERE username = ? AND (NOT local_only OR ?)
            """, (rs, i) -> User.withUsername(rs.getString("username"))
                .password(rs.getString("password_hash")).roles(rs.getString("role")).build(),
                name, local).stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Unknown user"));
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        return http.authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.GET, "/api/v1/session").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/v1/me/payroll").hasRole("EMPLOYEE")
                .anyRequest().hasRole("OWNER"))
            .requestCache(cache -> cache.disable())
            .exceptionHandling(errors -> errors.authenticationEntryPoint((req, res, e) -> res.setStatus(401)))
            .formLogin(form -> form.loginPage("/api/v1/login")
                .successHandler((req, res, auth) -> res.setStatus(204))
                .failureHandler((req, res, ex) -> res.setStatus(401)))
            .logout(logout -> logout.logoutUrl("/api/v1/logout")
                .logoutSuccessHandler((req, res, auth) -> res.setStatus(204)))
            .build();
    }

    record SessionInfo(String username, String role, String csrf) {}

    @GetMapping("/api/v1/session")
    SessionInfo session(Authentication auth, CsrfToken token) {
        if (auth == null) return new SessionInfo(null, null, token.getToken());
        String role = auth.getAuthorities().iterator().next().getAuthority().substring("ROLE_".length());
        return new SessionInfo(auth.getName(), role, token.getToken());
    }
}
