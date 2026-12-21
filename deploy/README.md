# 새 버전 배포

기존 [Netlify 운영 사이트](https://boardmanagement.netlify.app/)는 루트 netlify.toml과 netlify-upload/를 계속 사용합니다. 새 버전은 별도 Linux 서버와 도메인에 배포합니다. 두 주소의 변경은 독립적입니다.

```mermaid
flowchart LR
    Browser["PC · Safari"] -->|HTTPS 및 운영자 인증| Web["Caddy · React"]
    Web -->|"/api/v1"| API["Spring Boot"]
    API --> DB[("PostgreSQL · 영속 볼륨")]
```

## 서버 전제와 설정

- Docker Engine과 Compose를 사용할 수 있는 Linux 서버를 준비합니다. 새 도메인의 DNS를 연결하고 서버의 80·443 포트를 엽니다. Caddy가 HTTPS 인증서를 발급하고 갱신합니다.
- 배포 파일은 deploy/compose.yaml을 사용합니다. API와 PostgreSQL은 컨테이너 네트워크에서만 접근하며 호스트 포트를 열지 않습니다. Caddy의 운영자 인증이 React 화면과 API 전부에 적용됩니다.
- deploy/production.env.example을 deploy/.env.production으로 복사합니다. 실제 도메인, 운영자 이름, BCrypt 해시, 데이터베이스 전용 무작위 비밀번호를 설정합니다. 운영자 해시는 서버에서 아래 명령으로 대화형 생성합니다. 결과를 환경 파일에 작은따옴표로 감싸 넣어 Compose의 달러 기호 해석을 막습니다.

```bash
docker run --rm -it caddy:2-alpine caddy hash-password
```

운영 설정의 BOARDGAME_SITE에는 프로토콜 없이 실제 도메인을 넣습니다. 배포 서버에서 저장소 루트를 기준으로 실행합니다.

```bash
docker compose --env-file deploy/.env.production -f deploy/compose.yaml up -d --build
docker compose --env-file deploy/.env.production -f deploy/compose.yaml ps
```

배포 후 새 주소에서 인증 없이 접속할 때 접근이 제한되는지 확인합니다. 운영자 계정으로 직원 화면과 급여 화면을 열고, /staff 경로에서 새로고침해도 React가 열리는지 확인합니다. HTTPS가 브라우저에서 정상인지 확인한 뒤 운영 기록을 입력합니다.

## 데이터와 업데이트

PostgreSQL의 database 볼륨은 컨테이너를 다시 만드는 동안에도 남습니다. Spring Boot가 시작할 때 Flyway가 보류 중인 스키마 변경을 적용합니다. 기존 Netlify HTML의 브라우저 기록은 새 서버로 자동 이관되지 않습니다. 새 운영 환경에 데이터를 넣기 전에 기존 기록이 있는 브라우저에서 JSON 백업을 받아 둡니다. 가져오기 기능과 POS 실데이터 수집은 후속 범위입니다.

스키마 업데이트 전에는 PostgreSQL 백업을 별도 위치에 보관합니다. 아래 명령은 Linux 배포 서버에서 실행합니다.

```bash
docker compose --env-file deploy/.env.production -f deploy/compose.yaml exec -T postgres pg_dump -U boardgame -Fc boardgame > boardgame.dump
```

코드를 업데이트하려면 배포 서버에서 변경 커밋을 받은 다음 up -d --build를 다시 실행합니다. GitHub 푸시는 Netlify의 기존 게시 절차를 실행하며 새 Docker 서버 업데이트는 서버에서 실행합니다.
앱 로그인은 Caddy 인증과 별도입니다. 최초 배포 시 [계정 안내](../backend/README.md)에 따라 운영 DB에 OWNER 계정을 등록하세요. Netlify 체험 계정은 운영 DB에 생성되지 않습니다.
