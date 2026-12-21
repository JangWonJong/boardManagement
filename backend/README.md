# Spring Boot 백엔드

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

근무는 시작일을 기준으로 월 집계에 배정합니다. 퇴근 시각이 출근 시각보다 빠르거나 같으면 다음 날 퇴근으로 계산합니다. 직원의 시급을 수정해도 기존 근무에는 당시 적용 시급이 유지됩니다. 신규 4주 반복 등록은 한 트랜잭션에서 처리합니다. 근무 이력이 있는 직원은 삭제할 수 없습니다. CSV는 서버가 반환한 급여 집계로 프런트에서 다운로드합니다.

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
