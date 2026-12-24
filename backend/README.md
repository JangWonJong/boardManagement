# Spring Boot 백엔드

## V4 근무시간 변경

직원과 사장님 모두 세션으로 로그인합니다. 공통 경로는 `/api/v1`이며 모든 POST에는 로그인 후 받은 CSRF 토큰이 필요합니다.

| 역할 | 메서드와 경로 | 처리 |
| --- | --- | --- |
| 직원 | POST /me/work-changes | 연장·단축 신청, 성공 시 201 |
| 직원 | GET /me/work-changes | 본인 신청 내역 |
| 직원 | POST /me/work-changes/{id}/cancel | 대기 중인 본인 신청 취소 |
| 사장님 | GET /work-changes?status=PENDING | 대기 목록. 상태를 생략하면 전체 내역 |
| 사장님 | POST /work-changes/{id}/approve | 승인 |
| 사장님 | POST /work-changes/{id}/reject | 반려. 본문 예시 `{"note":"마감 시각을 확인해 주세요"}` |

직원 신청 본문 예시

```json
{
  "shiftId": 1,
  "baseApprovalId": null,
  "requestedStart": "2025-01-31T17:00",
  "requestedEnd": "2025-01-31T23:30",
  "reason": "마감 지연"
}
```

개인 급여 내역의 `entries[].id`와 `approvalId`를 각각 shiftId와 baseApprovalId에 사용합니다. 첫 신청은 null이며 재신청은 직전 승인 ID를 보냅니다. 시각은 한국 현지 분 단위이며 익일 퇴근은 다음 날짜를 명시합니다. 시작일은 고정하고, 종료가 지난 24시간 미만의 근무만 허용합니다. 휴게와 적용 시급은 근무표에서 가져옵니다. deltaMinutes와 deltaPay는 직전 기준 대비 증감입니다.

승인 시 두 급여 API가 같은 work_settlement 뷰에서 새 시간을 읽습니다. 대기·반려·취소는 정산을 바꾸지 않습니다. /shifts는 예정 시간 그대로입니다. 이력이 있는 근무는 삭제할 수 없고 대기 또는 승인된 근무는 직접 수정할 수 없습니다. 잘못된 입력은 400, 권한 부족은 403, 중복 처리·오래된 기준·승인 시 시간 겹침은 409입니다.

저장소 루트에서 Maven 패키징 후 `node backend/test/work-changes.mjs`로 검증합니다. 로컬 PostgreSQL의 독립 스키마에 Flyway를 실행하고 테스트가 끝나면 해당 스키마만 삭제합니다.

## 로컬 실행

Java 17, Maven, Docker Compose가 필요합니다. Docker 대신 로컬 PostgreSQL을 사용할 경우 BOARDGAME_DB_URL, BOARDGAME_DB_USER, BOARDGAME_DB_PASSWORD 환경 변수를 지정합니다.

저장소 루트에서 PostgreSQL을 시작한 뒤 Spring Boot를 실행합니다.

```powershell
docker compose -f backend/compose.yaml up -d --wait
mvn -f backend/pom.xml spring-boot:run
```

별도 터미널에서 프런트를 실행합니다.

```powershell
npm.cmd install
npm.cmd run dev
```

프런트는 http://localhost:5173 에서 확인할 수 있습니다. Vite가 /api/v1 요청을 http://127.0.0.1:8080 으로 전달합니다. BOARDGAME_API_PORT로 서버 포트를 바꾼 경우 Vite 실행 전에 BOARDGAME_API_ORIGIN도 설정합니다. PostgreSQL은 기본 54329 포트로 로컬에만 바인딩되며 Flyway가 테이블을 생성합니다. 컨테이너를 중지하고 재시작해도 Compose 볼륨에 기록이 남습니다.

Spring Security 세션을 사용합니다. 새 DB에는 계정이 자동 생성되지 않습니다. accounts에 username, BCrypt password_hash, role을 등록합니다. OWNER는 employee_id를 비우고 EMPLOYEE는 해당 employees.id를 연결합니다. local_only가 true인 테스트 계정은 기본 루프백 주소와 기본 로컬 DB URL에서만 로그인됩니다. 배포 서버에는 별도의 강력한 비밀번호로 계정을 준비하세요.

GET /api/v1/session 응답의 csrf를 X-CSRF-TOKEN 헤더에 넣어 POST /api/v1/login에 username, password를 폼으로 전송합니다. 로그인 후 세션을 다시 조회해 새 토큰을 변경 요청과 POST /api/v1/logout에 사용합니다. 직원에게는 GET /api/v1/me/payroll?month=2026-12로 본인 근무와 급여만 제공합니다. 아래 API는 사장님 전용입니다.

| 기능 | 경로 |
| --- | --- |
| 직원 목록·등록 | GET·POST /api/v1/staff |
| 직원 수정·삭제 | PUT·DELETE /api/v1/staff/{id} |
| 근무 목록·등록 | GET·POST /api/v1/shifts |
| 근무 수정·삭제 | PUT·DELETE /api/v1/shifts/{id} |
| 월별 직원 급여 | GET /api/v1/payroll?month=2026-12 |

근무는 시작일을 기준으로 월 집계에 배정합니다. 퇴근 시각이 출근 시각보다 빠르거나 같으면 다음 날 퇴근으로 계산합니다. 직원의 시급을 수정해도 기존 근무에는 당시 적용 시급이 유지됩니다. 일괄 등록은 한 트랜잭션에서 처리합니다. 근무 이력이 있는 직원은 삭제할 수 없습니다. CSV는 서버가 반환한 급여 집계로 프런트에서 다운로드합니다.

이 백엔드는 루프백에만 바인딩하는 로컬 개발용입니다. 운영 로그인, 매장별 권한, 동시 편집 버전 검사, 기존 JSON 이관은 후속 단계입니다. 홈의 전일 대비는 마감된 예시 영업일끼리 비교하고, 매출 탭의 월별 추이도 샘플 값입니다.

## POS 매출 데이터베이스

V2 마이그레이션은 한 매장의 테이블과 POS 거래를 저장할 테이블을 추가합니다. 여러 POS 제공자를 연결할 수 있으며, 실제 매장별 데이터 격리는 다점포 지원을 시작할 때 별도로 추가합니다.

```mermaid
erDiagram
    POS_CONNECTIONS ||--o{ POS_TABLE_MAPPINGS : maps
    CAFE_TABLES ||--o{ POS_TABLE_MAPPINGS : uses
    POS_CONNECTIONS ||--o{ POS_ORDERS : imports
    CAFE_TABLES o|--o{ POS_ORDERS : serves
    POS_ORDERS ||--o{ POS_PAYMENTS : has
    POS_PAYMENTS ||--o{ POS_REFUNDS : has
    POS_CONNECTIONS ||--o{ POS_SYNC_CHECKPOINTS : tracks
```

| 테이블 | 기록하는 데이터 |
| --- | --- |
| pos_connections | POS 제공자, 외부 매장 ID, 연결 활성 여부 |
| cafe_tables, pos_table_mappings | 실제 테이블과 POS 테이블 ID의 대응 관계 |
| pos_orders | 주문 ID, POS 테이블 ID, 매핑된 내부 테이블 및 당시 표시명 |
| pos_payments, pos_refunds | 결제와 부분 환불 각각의 식별자, 원 단위 금액, 발생 시각, 영업일 |
| pos_sync_checkpoints | POS 연결과 수집 스트림별 마지막 성공 커서 |

### 매출 집계와 동기화

- 결제 금액과 환불 금액은 각각 양수 원 단위 정수로 저장합니다. 순매출은 선택 영업일에 발생한 결제 합계에서 같은 영업일에 발생한 환불 합계를 뺀 값입니다. 결제가 마감된 다음 날 환불된 경우 그 환불은 다음 영업일에 잡는 것을 초안 기준으로 삼습니다. 실제 마감 기준은 POS 자료와 대조해 확정합니다.
- 시간별 집계는 발생 시각을 매장 시간대로 변환합니다. 운영 중 전일 비교에는 양쪽 영업일에서 같은 시각까지의 거래만 사용하고, 마감 후에는 전체 영업일을 비교합니다.
- 주문 한 건에 여러 결제, 결제 한 건에 여러 부분 환불을 연결할 수 있습니다. 외부 ID의 실제 범위가 주문별 또는 결제별인지 제공자와 검증합니다. 거래 집계는 결제와 환불을 각각 집계한 뒤 합쳐, 분할 결제나 다중 환불 때문에 금액이 반복 합산되지 않게 합니다.
- 미매핑 주문도 매장 전체 집계에 포함합니다. 테이블별 집계에서는 미매핑 구간에 표시합니다. 이미 매핑된 주문은 테이블의 당시 표시명을 갖고 있어, 이름 변경이 과거 기록을 조용히 바꾸지 않습니다.
- 거래 저장과 커서 갱신을 같은 트랜잭션으로 처리할 계획입니다. 동일 외부 ID는 기존 기록으로 처리하며, 이전 업데이트가 뒤늦게 도착해 최신 주문을 덮지 않도록 원본 변경 시각 또는 POS가 제공하는 버전을 확인합니다. 누적 환불 한도는 결제 행을 잠근 트랜잭션 안에서 검증하고, 순서가 바뀐 응답은 원래 결제 조회 후 재처리합니다.
- POS 인증키는 서버 환경 변수에 보관합니다. 이 스키마에는 카드번호나 결제 자격 증명을 저장하는 필드가 없습니다. 메뉴별 매출, 원가와 수수료는 제품에서 내려주는 자료를 확인한 뒤 추가합니다.

이 단계에서는 테이블과 집계 규칙을 정의했습니다. POS 수집기와 저장 API, 샘플 차트의 실데이터 연결은 제공자 확정 후 구현합니다.

## V5 직원 로그인과 첫 근무

신규 직원의 이름은 로그인 아이디로 사용한다. 사장님이나 다른 직원과 아이디가 겹치면 등록되지 않는다. 이름을 수정해도 내부 계정 키는 고정되므로 신청 내역과 비밀번호가 유지된다. 기존 직원과 계정은 마이그레이션에서 변경하지 않는다.

직원 등록 요청의 선택 필드 `schedule`에는 date, start, end, breakMinutes, repeat를 전달한다. 날짜 목록 dates를 함께 전달하면 지정한 날짜에만 등록한다. dates를 생략하고 repeat가 true이면 기존 방식대로 첫날부터 4주를 등록한다. 직원, 계정, 근무 중 하나라도 실패하면 모두 롤백한다.

직원은 로그인 후 비밀번호 변경에서 현재 비밀번호와 새 비밀번호를 입력한다. 새 비밀번호는 8자 이상, UTF-8 기준 72바이트 이내다. 변경 후 다른 세션은 다음 요청에서 만료된다. 공통 초기 비밀번호는 공개 서비스에서 사칭 위험이 있으므로 첫 접속 때 변경을 권장한다.

### 일정 일괄 등록

사장님 전용 POST /api/v1/shifts/batch는 rows 배열에 직원별 staffId, date, start, end, breakMinutes를 1~300건 받는다. 반복 일정은 날짜별 행으로 전송한다. 직원 ID 순으로 잠근 뒤 기존 승인 반영 시간 및 같은 요청 내 중복을 확인한다. 성공 시 등록 당시 시급이 포함된 근무 목록을 201로 반환한다. 일부 행만 저장하지 않는다.

## V6 주간 근무 패턴과 선택 편집

Flyway V6는 weekly_patterns 테이블을 추가한다. 요일은 일요일 0부터 토요일 6까지이며 직원과 요일당 한 구간이다. 기존 근무를 생성하거나 변경하지 않는다.

- GET /api/v1/patterns 로 사장님이 전체 패턴을 조회한다.
- PUT /api/v1/patterns/{id} 로 직원 한 명의 days 목록을 교체한다. 빈 배열이면 패턴을 제거한다. 자정을 넘는 근무는 다음 요일의 출근과 겹치지 않아야 한다.
- POST /api/v1/shifts/selection 에 조회 시점의 rows와 action(UPDATE 또는 DELETE)을 전달한다. UPDATE에는 start, end, breakMinutes가 필요하다. 최대 300건이며 직원과 근무를 ID 순으로 잠근 뒤 조회 당시 값과 비교한다. 중복, 변경된 행, 승인·신청 이력 보호 조건 위반 시 모두 롤백한다.

## V7 직급별 기본 시급

Flyway V7은 pay_grades 테이블과 employees.grade_id 외래 키를 추가한다. 기존 직원의 직급은 미지정이며 시급과 근무 기록은 유지된다. 새 프론트엔드는 직급 목록을 조회하므로 서버를 먼저 배포한다.

- 사장 계정으로 GET /api/v1/grades에서 목록을 조회한다. POST /api/v1/grades와 PUT /api/v1/grades/{id}에는 name과 wage를 보낸다. 직급 이름은 1~30자이고 시급은 양의 정수다.
- 직원 등록·수정 시 gradeId와 wage를 함께 보내면 개인별 wage가 우선한다. gradeId만 보내면 직급 기본 시급을 사용한다. 직급을 지정하지 않을 때는 wage가 필요하다.
- 직급의 기본 시급을 바꿔도 직원별 시급은 유지한다. V9부터 직원의 시급 변경은 아래 적용일 규칙을 따른다.

## V8 근무 설정 및 V9 입퇴사·시급 이력

- 사장 전용 /api/v1/shift-presets에서 매장 공통 요일과 근무시간을 등록·수정·삭제한다. dayMask는 일요일부터 토요일까지 순서대로 1, 2, 4, 8, 16, 32, 64를 더한다.
- 직원 등록·수정에서 hiredOn은 최초 입사일이다. 미등록 직원은 날짜 제한 없이 재직으로 시작한다. 기존 직원의 입사일을 임의로 생성하지 않는다.
- POST /api/v1/staff/{id}/employment 에 status(ACTIVE, LEAVE, LEFT)와 effectiveOn을 보낸다. 해당 날짜부터 적용한다. 재직 기간과 충돌하는 근무가 있으면 저장을 거부한다. 퇴사 직원을 재입사 처리하면 기존 직원 ID와 계정을 사용한다.
- PUT /api/v1/staff/{id}에서 시급을 변경할 때 wageFrom을 함께 지정한다. 출근일 기준 해당 날짜부터 다음 적용일 직전까지 기존 근무와 신규 근무에 반영한다. 승인된 시간은 고정하고 승인 대기 건의 시급이 바뀌면 전체 요청을 거부한다. 같은 날짜를 정정하면 마지막 입력이 우선하며 이전 값도 GET /api/v1/staff-history에 남는다. 오늘은 한국 표준시 기준이다.
- 배포 시 Spring Boot가 Flyway를 실행한다. 서버 버전을 확인한 뒤 프론트를 배포한다.

## V10 월별 기본급 정산과 명세서

서버 시작 시 Flyway가 payroll_closings 테이블과 확정한 근무 기록을 보호하는 트리거를 만든다. 기존 월은 미확정 상태로 유지한다.

- 사장 계정으로 GET /api/v1/payroll/review?month=YYYY-MM에서 정산 내역과 승인 대기·미종료 근무를 확인한다. 근무가 없거나 대기 또는 미종료 건이 남아 있으면 확정할 수 없다.
- POST /api/v1/payroll/close?month=YYYY-MM에 검토한 rows와 revision을 보낸다. 검토 이후 내역이 바뀌면 다시 조회한다. 확정 시 직원명, 근무별 시급, 시간과 금액을 보관한다.
- 수정이 필요하면 POST /api/v1/payroll/reopen?month=YYYY-MM에 revision과 해제 사유인 reason을 보낸다. 수정 후 다시 확정하며 이전 확정 기록은 보존한다.
- 직원은 GET /api/v1/me/statement?month=YYYY-MM으로 본인 내역만 조회한다. 명세서 금액은 휴게시간을 제외한 기본급이며 수당, 공제, 실제 지급액은 포함하지 않는다.

## V11 지급 완료 기록

- 사장님이 확정된 월의 근무가 있는 직원만 지급 완료로 기록한다. 송금 기능은 제공하지 않는다.
- GET /api/v1/payroll/review?month=YYYY-MM의 payments는 현재 확정 건의 지급 이력을 최신순으로 반환한다. 직원별 첫 기록으로 현재 상태를 판단하며 기록이 없으면 지급 대기다.
- POST /api/v1/payroll/payment?month=YYYY-MM에 revision, staffId, paid, previousId를 보낸다. previousId는 해당 직원의 가장 최근 기록 ID이며 최초는 0이다. 기록을 취소할 때는 reason이 필요하다.
- 활성 지급 기록이 있는 동안 정산 해제가 제한된다. 잘못 기록했다면 사유를 입력해 취소한다. 다시 확정한 정산에는 이전 지급 상태를 승계하지 않는다. 이전 이력은 payroll_payment_events에 남는다.

## V12 주휴 검토

- POST /api/v1/payroll/weekly-holidays?month=YYYY-MM은 사장님 전용이다. staffId, previousId(최초 0), 검토한 entries와 weeks를 전송한다. 서버가 대상 주와 금액을 다시 계산한다.
- weekly_holiday_reviews에 검토 이력을 추가한다. 급여 행의 pay는 기본급과 검토된 주휴수당의 합이며 entries의 pay는 기본급이다. 기본급은 주휴수당을 더하기 전의 근무별 금액으로 유지한다.
- 이전 검토와 같은 달의 근무 내역이 다르면 stale로 표시하고 주휴수당 합산에서 제외한다. 미검토·재검토 상태에서 마감할 수 없다. V12 이전에 마감한 명세서는 당시의 기본급을 유지한다.
