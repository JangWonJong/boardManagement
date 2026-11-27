# 보드게임 카페 매니저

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
| 근무표 | 월 이동, 날짜 선택, 일정 등록·수정·삭제, 신규 일정 4주 반복, 휴게시간 차감과 자정 넘김 계산 | 현재 월 달력과 오늘 표시, 일정 및 등록 영역 |
| 급여 | 해당 월 직원별 기본급 집계, CSV 다운로드, JSON 백업·복원 | 합계, 직원별 집계 빈 화면, 백업 영역 |
| 직원 관리 | 직원 등록, 시급 수정, 근무 이력이 없는 직원 삭제 | 목록 빈 화면과 등록 영역 |

원본은 직원과 근무 기록을 브라우저 localStorage에 저장하고 근무 등록 시점의 시급을 기록합니다. 원본에 서버 저장, 여러 기기 간 동기화, 로그인과 권한, 주휴·야간·연장 수당 및 공제 계산은 없습니다. React 초기 화면은 URL 기반 탭 이동과 기본 레이아웃을 구현했습니다. 원본 데이터 연결과 운영 기능은 후속 범위입니다. 정적 호스팅 시 직접 접속과 새로고침을 위해 앱 경로를 index.html로 되돌리는 설정이 필요합니다.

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

GitHub 저장소를 Netlify에 연결하면 루트의 netlify.toml이 임시 운영용 netlify-upload 폴더를 게시합니다. 이 폴더의 index.html은 원본 HTML 사본이며 빌드가 필요 없습니다. 배포한 화면에서 저장한 기록은 해당 사이트 주소의 브라우저 저장소에 보관됩니다. 기존 기록은 급여 탭의 JSON 백업·복원으로 옮길 수 있습니다.
