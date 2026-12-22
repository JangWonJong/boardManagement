# Netlify 매장 운영 경로

기존 루트는 브라우저 저장 방식이고 /preview/와 /staff-demo/는 예시 데이터만 사용한다. /app/은 별도 운영 빌드이며 API가 연결되지 않으면 로그인을 차단한다. 이전 브라우저 기록을 자동으로 복사하지 않는다.

## 서버 연결

1. 별도 영속 PostgreSQL과 백업을 준비한다. 기존 PC의 DB 포트는 외부에 열지 않는다.
2. 백엔드 서비스의 빌드 루트를 backend로 지정하고 Dockerfile로 실행한다. SPRING_PROFILES_ACTIVE=hosted, BOARDGAME_DB_URL(JDBC), BOARDGAME_DB_USER, BOARDGAME_DB_PASSWORD, BOARDGAME_GATEWAY_SECRET을 서버 환경에만 둔다. 내부망 DB를 사용하고 외부 연결은 인증서 검증이 가능한 TLS를 사용한다. PORT는 호스트가 지정하며 기본은 8080이다.
3. 서버 로그에서 Flyway V5 성공을 확인한다. 최초 OWNER는 별도 BCrypt 해시로 한 번만 발급한다. 이후 직원 등록 시 이름을 로그인 아이디로 사용하는 EMPLOYEE 계정이 자동으로 생성된다. 기존 계정은 유지되며 기존 직원에 대한 자동 발급은 없다. 공통 초기 비밀번호가 그대로인 동안 이름만 아는 사람도 로그인할 수 있으므로 직원이 등록 직후 개인 비밀번호로 변경하도록 안내한다.
4. Netlify Production의 Functions 환경에 BOARDGAME_PUBLIC_ORIGIN=https://boardmanagement.netlify.app 및 BOARDGAME_API_ORIGIN(백엔드 HTTPS 주소, 경로와 끝 슬래시 제외), BOARDGAME_GATEWAY_SECRET을 설정한다. 양쪽 비밀키는 동일한 32바이트 이상의 무작위 값을 사용한다. VITE_ 변수나 저장소에 넣지 않는다. DB 암호는 Netlify에 전달하지 않는다.
5. npm run build:netlify로 두 빌드를 생성한다. 배포 후 /app/에서 테스트 직원 등록, 근무 저장, 다른 브라우저에서 본인 조회와 변경 신청, 사장님 승인, 재로그인 후 양쪽 급여 일치를 확인한다. /preview/에서는 운영 데이터를 조회하지 않는다.

## 로컬 검증

Railway와 Neon의 무료 환경에서는 운영 프로필이 유휴 연결을 유지하지 않고 최대 4개까지만 사용한다. 유휴 연결은 60초 이후 정리 대상이 되며 주기적인 keepalive는 비활성화한다. 앱과 DB가 함께 절전 상태라면 첫 요청이 시간 제한을 넘길 수 있다. 쓰기 응답이 끊긴 경우 먼저 목록을 다시 조회한다.

Neon은 Flyway가 사용하는 직접 연결 호스트를 지정한다. JDBC URL은 `jdbc:postgresql://<direct-host>:5432/<database>?sslmode=verify-full&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory` 형식을 사용한다. 사용자명과 암호는 URL에 넣지 않는다. Railway는 backend를 루트로 설정하고 hosted 프로필을 활성화한다. 무료 플랜의 남은 크레딧과 외부 DB 연결 가능 여부를 확인하고, 유료 업그레이드 없이 진행한다.

### 회귀 테스트

저장소 루트에서 Maven 패키징 후 node backend/test/work-changes.mjs --hosted 를 실행한다. 로컬 PostgreSQL 별도 스키마에 운영 프로필을 연결한다. 외부 HTTPS 전송만 로컬로 대체하므로 실제 Netlify 도메인과 쿠키 전달은 배포 후 확인해야 한다.

운영 서버를 교체하기 전에 DB 백업과 복구를 점검한다. 연결 실패 시 체험용 저장소로 전환하지 않는다. 연장·단축 외의 휴가, 교환, 대타와 매출 통계는 실데이터 대상에서 제외한다.
