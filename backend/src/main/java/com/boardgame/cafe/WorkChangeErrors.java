package com.boardgame.cafe;

import java.sql.SQLException;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ProblemDetail;
import org.springframework.http.HttpStatusCode;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice(assignableTypes = {WorkChangeController.class, OperationsController.class})
class WorkChangeErrors {
    @ExceptionHandler(DataAccessException.class)
    ProblemDetail databaseError(DataAccessException error) {
        if (!(error.getMostSpecificCause() instanceof SQLException sql) || sql.getSQLState() == null) throw error;
        return switch (sql.getSQLState()) {
            case "WC403" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(403), "이 근무 요청을 처리할 권한이 없습니다.");
            case "P0002" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(404), "요청 또는 계정을 찾을 수 없습니다.");
            case "23505" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "이미 검토 중인 신청이 있습니다.");
            case "23503" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "연결된 기록이 있어 변경할 수 없습니다.");
            case "WC409" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "변경 신청 상태나 근무 기준을 다시 확인해 주세요.");
            case "WC410" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "다른 근무와 시간이 겹칩니다.");
            case "23514", "WC400" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(400), "같은 근무일의 종료된 연장·단축 시간과 휴게시간을 확인해 주세요.");
            default -> throw error;
        };
    }
}
