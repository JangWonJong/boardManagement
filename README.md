# 보드게임 카페 매니저

## 저장소 구조

| 경로 | 역할 |
| --- | --- |
| [front/](./front) | React + Vite 화면과 API 연동 |
| [backend/](./backend/README.md) | Spring Boot + PostgreSQL 로컬 API |
| [deploy/](./deploy/README.md) | 별도 서버의 React·Spring Boot·PostgreSQL 배포 설정 |
| netlify-upload/ | 현재 Netlify에 게시하는 임시 운영 HTML |
| netlify/functions/, db/, server-preview/ | PostgreSQL 기반 기존 Netlify 서버 초안 |

루트에서 npm.cmd install을 실행하면 npm 워크스페이스가 프런트 의존성도 설치합니다. npm.cmd run dev와 npm.cmd run build는 front/에 위임됩니다. Spring Boot와 PostgreSQL 실행 방법은 backend/README.md를 참고합니다.

## 접속 주소

| 환경 | 주소 | 확인할 수 있는 내용 |
| --- | --- | --- |
| 로컬 React | [http://localhost:5173](http://localhost:5173/) | 홈, 직원 등록, 근무표, 급여, 매출 초안 |
| 로컬 매출 | [http://localhost:5173/sales](http://localhost:5173/sales) | 샘플 매출 그래프와 POS 연동 화면 |
| Netlify 운영 | [https://boardmanagement.netlify.app](https://boardmanagement.netlify.app/) | 현재 게시된 임시 운영용 HTML |
| Netlify 역할별 미리보기 | [로그인](https://boardmanagement.netlify.app/preview/) | 사장님 kayooni 또는 직원 suzi, 공통 체험 번호 0000 |
| GitHub | [boardManagement](https://github.com/JangWonJong/boardManagement) | 원격 main 브랜치의 소스 |

로컬 주소는 npm.cmd run dev를 실행하는 동안 접속할 수 있습니다. 5173 포트를 이미 사용 중이면 터미널에 출력된 주소를 이용합니다. Netlify는 연결된 main에 푸시된 커밋을 배포하며, 현재 게시 폴더는 netlify-upload입니다.

## 로컬 직원·근무·급여 흐름

공개 미리보기는 화면 선택용이며 서버 인증이나 실제 DB를 사용하지 않습니다. 같은 탭에서 직원으로 신청한 뒤 로그아웃하고 사장님으로 로그인해 직원 요청 승인함을 열 수 있습니다. 2026년 12월 예시 일정과 요청은 탭의 세션 저장소에만 남습니다. 실데이터는 입력하지 마세요.

직원 관리에서 이름과 시급을 등록한 뒤 근무표에서 날짜와 직원을 선택합니다. 출퇴근 시각과 휴게시간을 입력해 저장하면 홈과 급여 화면에 반영됩니다. 급여 화면에서 월을 선택하고 직원 이름을 펼치면 근무별 시간과 적용 시급을 확인할 수 있습니다. 시급 변경은 새로 등록할 근무부터 적용되며, 같은 직원의 기존 일정을 수정할 때는 그 일정에 저장된 시급을 유지합니다.

React에서 저장한 직원과 근무는 Vite 프록시를 통해 로컬 Spring Boot API와 PostgreSQL에 기록됩니다. 급여 화면에서 선택 월 CSV와 전체 JSON을 내려받을 수 있습니다. 이전 브라우저 기록은 별도이며 자동 이관하지 않습니다. Netlify 운영 HTML의 저장 방식은 유지됩니다.

Node.js 20.19+ 또는 22.12+에서 실행합니다.

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run build
```

## 원본 디자인

[임시 운영용 HTML](./boardgame_manager_temporary.html)은 회색 배경 위에 최대 520px 흰색 본문을 중앙 배치합니다. 주사위 로고와 옅은 초록색 상태 표시가 있는 헤더, 2열 요약 카드, 둥근 테두리의 패널, 7열 달력으로 구성됩니다. 주요 버튼과 선택한 날짜는 어두운 색을 씁니다. 하단 메뉴는 화면 아래에 고정되고 안전 영역을 확보합니다. 네 메뉴는 아이콘과 레이블을 함께 보여주며 선택한 메뉴에는 연회색 배경이 들어갑니다.

## 원본 기능과 React 구현 범위

| 탭 | 원본 HTML에서 동작하는 기능 | 현재 React 화면 |
| --- | --- | --- |
| 홈 | 선택 월 근무시간과 예상 인건비 요약, 등록 인원, 오늘 근무 인원과 일정 | 요약 카드, 일정 빈 화면, 근무표 링크 |
| 근무표 | 월 이동, 날짜 선택, 일정 등록·수정·삭제, 신규 일정 4주 반복, 휴게시간 차감과 자정 넘김 계산 | 월 이동과 날짜 선택, 직원 연결, 일정 등록·수정·삭제, 4주 반복 |
| 급여 | 해당 월 직원별 기본급 집계, CSV 다운로드, JSON 백업·복원 | 월별 직원 집계와 근무 상세, CSV와 JSON 내보내기 |
| 직원 관리 | 직원 등록, 시급 수정, 근무 이력이 없는 직원 삭제 | 직원 등록·수정과 근무 기록이 없는 직원 삭제 |

원본은 직원과 근무 기록을 브라우저 localStorage에 저장하고 근무 등록 시점의 시급을 기록합니다. 원본에 서버 저장, 여러 기기 간 동기화, 로그인과 권한, 주휴·야간·연장 수당 및 공제 계산은 없습니다. React에는 URL 기반 탭 이동, 직원·근무 기록의 로컬 PostgreSQL 저장, 서버 급여 집계를 구현했습니다. 원본 데이터 이관과 운영 배포는 후속 범위입니다. 정적 호스팅 시 직접 접속과 새로고침을 위해 앱 경로를 index.html로 되돌리는 설정이 필요합니다.

## React 컴포넌트 구성

| 위치 | 현재 컴포넌트 | 기능 추가 시 분리할 컴포넌트 |
| --- | --- | --- |
| 공통 | ManagerLayout | AppHeader, BottomNavigation, Panel, EmptyState |
| 홈 / | Home | StatCard, TodayShiftList |
| 근무표 /schedule | Schedule | MonthNavigator, ScheduleCalendar, DayShiftList, ShiftForm |
| 급여 /pay | Payroll | PayrollSummary, EmployeePayrollList, BackupPanel |
| 직원 /staff | Staff | StaffList, StaffForm, WageEditor |

후속 개발에서도 하단 메뉴 순서와 레이블, 2열 요약 카드, 선택 날짜와 등록 일정 표시, 목록 바로 아래에 입력 폼을 두는 흐름을 유지합니다. 원본 기록 연동 시에는 기존 저장 데이터에서 등록 시점의 시급을 보존하고, 백업 복원 전 교체 확인을 유지합니다.

## Netlify 배포

GitHub 저장소를 Netlify에 연결하면 루트의 netlify.toml이 임시 운영용 netlify-upload 폴더를 게시합니다. 루트의 index.html은 원본 HTML 사본입니다. Netlify 빌드는 React 미리보기를 같은 게시 폴더의 preview/ 경로에 생성합니다. 미리보기는 예시 데이터를 조회하며 운영 API에 연결하지 않습니다. 배포한 화면에서 저장한 기록은 해당 사이트 주소의 브라우저 저장소에 보관됩니다. 기존 기록은 급여 탭의 JSON 백업·복원으로 옮길 수 있습니다.

## 서버 저장 준비

임시 운영용 HTML은 현재 브라우저 저장을 사용합니다. 서버 API는 Netlify Functions의 /api/records로 준비했습니다. Netlify의 Data & Storage → Database에서 PostgreSQL 데이터베이스를 만든 뒤 db/schema.sql을 적용합니다. Netlify Database의 NETLIFY_DB_URL을 사용하며 외부 PostgreSQL을 쓸 때는 Functions 범위의 BOARDGAME_DATABASE_URL로 지정합니다. 같은 범위에 BOARDGAME_ACCESS_TOKEN을 등록합니다. 접근 토큰은 최소 32자의 무작위 값으로 생성해 서버 환경과 허가된 사용자에게만 보관합니다.

인증된 GET 요청은 직원과 근무 목록 및 revision을 반환합니다. PUT에는 Authorization: Bearer 토큰, Content-Type: application/json, GET에서 받은 revision 및 저장할 staff와 shifts 전체를 보냅니다. 두 기기가 같은 버전을 수정하면 늦게 도착한 요청에는 409가 반환됩니다. 최신 데이터를 다시 불러온 뒤 변경 사항을 반영해야 합니다. 첫 서버 이관에는 급여 탭에서 다운로드한 JSON 백업을 사용할 수 있습니다.

서버 연동 HTML 초안은 server-preview/index.html에 있습니다. 운영 접근 키를 입력한 뒤 서버 기록을 표시하며, 현재 Netlify 게시 폴더에는 포함되지 않습니다. 기존 배포 주소의 브라우저에 기록이 있다면 전환 전에 급여 탭에서 JSON 파일을 내려받고, 전환 후 서버 기록이 비어 있는지 확인한 뒤 한 번만 복원합니다. 운영 DB, 접근 키 설정과 배포가 남아 있습니다.

## 매출·POS 연동 화면 및 설계 초안

React의 /sales에서 예시 영업일의 매출을 확인할 수 있습니다. PC에서는 왼쪽 메뉴의 매출 관리, 모바일에서는 기존 네 탭 중 홈의 매출 보기로 진입합니다. 샘플 합계는 결제 180,000원에서 환불 6,000원을 뺀 순매출 174,000원이며, 미매핑 주문 8,000원을 포함합니다.

| 화면 | 보여주는 내용 | 실제 연동 후 사용자 행동 |
| --- | --- | --- |
| 매출 요약 | 결제 합계, 취소·환불, 순매출, 예상 운영 손익과 비용 항목 | 영업일이나 기간 선택, POS 마감 합계 확인 |
| 테이블 매출 | 테이블별 주문 건수, 환불, 순매출 및 미매핑 금액 | 필요할 때만 주문 상세 확인 |
| POS 연동 | 연결 상태, 테이블 매핑, 테이블 정보가 빠진 주문 | 최초 연결 및 매핑, 동기화 실패나 미매핑 예외 처리 |

### 데이터 흐름

```mermaid
flowchart LR
    POS["매장 POS · 주문·결제·환불"] --> SYNC["서버 수집 · 웹훅 또는 주기 조회"]
    SYNC --> SALES["PostgreSQL · 주문·결제·환불"]
    MAP["매장 테이블 ↔ POS 테이블 매핑"] --> REPORT["영업일·테이블별 집계"]
    SALES --> REPORT
    SHIFTS["근무표 · 예상 인건비"] --> REPORT
    COSTS["원가·수수료·고정비"] --> REPORT
    REPORT --> APP["React · 매출 요약·테이블 매출"]
    SYNC --> EXCEPTIONS["POS 연동 화면 · 동기화 실패·미매핑"]
    SALES --> EXCEPTIONS
```

### 저장과 집계 원칙

- 매장 테이블에는 변경 가능한 표시 번호와 내부 ID를 둡니다. 매장·POS 제공자·외부 테이블 ID를 기준으로 매핑합니다. 주문에 내부 테이블 ID와 당시 표시 번호를 기록해 나중에 매핑이나 번호가 바뀌어도 과거 집계를 유지합니다.
- 주문, 결제, 환불은 별도 기록으로 둡니다. 외부 제공자·매장·외부 식별자 조합에 고유 제약을 두고, 같은 데이터를 다시 가져와도 중복 집계되지 않게 합니다. 분할 결제와 부분 환불에 각각 원본 식별자를 사용합니다.
- 동기화 진행 지점은 수집분을 저장한 뒤 업데이트합니다. 중단 시 마지막 완료 지점부터 다시 가져옵니다. 테이블 정보가 없는 결제는 미매핑으로 표시하고 매장 전체 합계에는 포함합니다.
- 거래 발생 시각과 매장 마감 기준으로 영업일을 계산합니다. 자정을 넘긴 결제와 다음 영업일 환불 처리 기준은 실제 POS 마감 내역과 대조해 확정합니다.
- 순매출은 결제액에서 취소·환불액을 뺀 값입니다. 예상 운영 손익은 순매출에서 입력된 예상 인건비, 식음료 원가, 수수료, 고정비를 뺍니다. 비용 집계에 빠진 항목은 운영 화면에서 표시할 계획입니다.

### 실제 연동 전 확인

매장 POS와 테이블오더 제품명, 조회 권한, 거래별 고유 ID, 결제 내역의 테이블 ID, 취소·부분 환불 조회 방식부터 확인합니다. 첫 검증은 매장에서 결제한 주문 1건과 환불 1건을 동기화하고, 같은 기간을 다시 가져온 뒤에도 POS 마감 합계와 일치하는지 확인하는 것입니다. 지금 초안은 React 샘플 데이터로만 동작하며, POS 호출, 저장, 근무표 비용 연결과 Netlify 운영 배포는 적용 전입니다.
