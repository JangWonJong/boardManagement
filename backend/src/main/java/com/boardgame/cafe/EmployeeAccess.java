package com.boardgame.cafe;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.UUID;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class EmployeeAccess {
    private final JdbcTemplate db;
    private final BCryptPasswordEncoder encoder;

    EmployeeAccess(JdbcTemplate db, BCryptPasswordEncoder encoder) {
        this.db = db;
        this.encoder = encoder;
    }

    private ResponseStatusException duplicate() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 로그인 이름입니다. 구분할 이름을 입력해 주세요.");
    }

    void register(long id, String name) {
        try {
            db.update("""
                INSERT INTO accounts(username, login_name, employee_id, role, password_hash, initial_password)
                VALUES (?, ?, ?, 'EMPLOYEE', ?, true)
                """, "staff-" + UUID.randomUUID(), name, id, encoder.encode("0000"));
        } catch (DuplicateKeyException ex) { throw duplicate(); }
    }

    void rename(long id, String name) {
        try {
            db.update("UPDATE accounts SET login_name=? WHERE employee_id=? AND login_name IS NOT NULL", name,id);
        } catch (DuplicateKeyException ex) { throw duplicate(); }
    }

    record PasswordChange(@NotBlank @Size(max=72) String currentPassword,
                          @NotBlank @Size(min=8,max=72) String newPassword) {}

    @PostMapping({"/me/password", "/owner/password", "/developer/password"})
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void change(@RequestBody @Valid PasswordChange input, Principal principal, HttpSession session) {
        String name = principal.getName();
        String hash = db.queryForObject("SELECT password_hash FROM accounts WHERE username=?",
            String.class, name);
        if (input.currentPassword().getBytes(StandardCharsets.UTF_8).length > 72 ||
            !encoder.matches(input.currentPassword(),hash))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "현재 비밀번호가 일치하지 않습니다.");
        if (input.newPassword().getBytes(StandardCharsets.UTF_8).length > 72 ||
            input.newPassword().strip().length() < 8 || input.newPassword().equals(input.currentPassword()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "기존과 다른 비밀번호를 8자 이상, 72바이트 이내로 입력해 주세요.");
        var versions = db.queryForList("""
            UPDATE accounts SET password_hash=?, initial_password=false, password_version=password_version+1
            WHERE username=? AND password_hash=? RETURNING password_version
            """,Integer.class,encoder.encode(input.newPassword()),name,hash);
        if (versions.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT, "다시 로그인해 주세요.");
        session.setAttribute("passwordVersion",versions.get(0));
    }
}
