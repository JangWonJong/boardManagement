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
            case "HR409" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "해당 근무일에 재직 중인 직원만 등록할 수 있습니다.");
            case "HR410" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "승인 대기 중인 근무가 있습니다. 검토를 마친 뒤 시급을 변경해 주세요.");
            case "PY409" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "급여가 확정된 달입니다. 사장님이 급여 관리에서 확정을 해제한 뒤 수정할 수 있습니다.");
            case "WC409" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "변경 신청 상태나 근무 기준을 다시 확인해 주세요.");
            case "WC410" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "다른 근무와 시간이 겹칩니다.");
            case "WC411" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(409), "변경한 퇴근 시각부터 승인할 수 있어요.");
            case "23514", "WC400" -> ProblemDetail.forStatusAndDetail(HttpStatusCode.valueOf(400), "같은 근무일의 연장·단축 시간과 휴게시간을 확인해 주세요.");
            default -> throw error;
        };
    }
}
