# Image Market 인증 작업 인수인계

첫 작업은 **A1 일반 로그인**이다. 이후 새 세션에서는 사용자가 지정한 작업 ID를 진행한다. 인증 전용 BFF를 유지하면서 브라우저 쿠키 관리와 백엔드의 계정 검증·토큰 발급 책임을 정리한다. 지금은 Next.js에서 기능과 배포 준비를 마치고, 백엔드 이관과 외부 세션 저장소 연결은 별도 작업으로 진행한다.

## 새 세션에서 시작하기

**A8은 두 단계로 진행한다.** 사용자가 “A8 작업 진행해”라고 요청하면 먼저 [A8 사전 분석](#a8-사전-분석)을 한국어로 보고하고 사용자 결정을 기다린다. 브랜치 생성과 구현은 사용자가 이관 방식을 선택한 뒤 시작한다.

1. 저장소 루트의 [AGENTS.md](../AGENTS.md)와 이 문서의 공통 결정, 배정받은 작업, 검증 항목을 읽는다. Next.js 코드를 작성하기 전에 설치된 `node_modules/next/dist/docs/app/`에서 관련 가이드를 읽는다. 인증은 `guides/authentication.md`, 쿠키는 `api-reference/functions/cookies.md`, Proxy는 `api-reference/file-conventions/proxy.md`를 참고한다.
2. `git status --short --branch`와 `git log -1 --oneline`으로 기준을 확인한다. 기존 변경이 있으면 담당 파일의 `git diff`와 `git diff --cached`를 확인한다. [기능별 배정표](#기능별-배정표)와 [작업 이력](#작업-이력)에서 담당 ID와 선행 작업을 찾아 실제 코드 반영 여부를 확인한다.
3. **에이전트가 코드 수정 전에 작업 브랜치를 자동 생성하고 전환한다.** 사용자가 지정한 기준 브랜치가 있으면 그 브랜치에서, 그 외에는 선행 작업이 반영된 현재 HEAD에서 시작한다. 아래 표의 `feat/` 이름을 사용한다. 예를 들어 A1은 `git switch -c feat/a1-auth-bff`로 시작한다.
4. 같은 작업을 이어갈 때는 기존 작업 브랜치를 확인하고 재사용한다. 다른 작업이 이미 같은 이름을 쓰면 `-2`, `-3`처럼 빈 이름을 선택한다. 기존 변경을 덮어쓰거나 임의로 초기화하지 않는다. 선행 변경 누락이나 작업 충돌로 기준을 정할 수 없으면 해당 문제만 사용자에게 알린다.
5. 배정된 기능을 구현하고 관련 검증을 실행한다. **에이전트가 이 문서의 작업 이력을 직접 업데이트한 뒤 사용자에게 한국어로 결과를 설명한다.** [작업 종료 절차](#작업-종료-절차)를 따른다.

**커밋·푸시·PR 생성과 병합은 사용자가 검토 후 직접 진행한다.** 에이전트는 변경을 작업 브랜치에 남겨 두고 자동 스테이징, 커밋, 푸시, PR 생성, 병합을 실행하지 않는다. 기존 스테이징 상태도 보존한다.

### 토큰 절약 원칙

- **읽기 범위** — 먼저 `rg -n "^#" docs/AUTH_HANDOFF.md`로 목차를 찾는다. 공통 절차와 확정된 설계, 담당 ID의 지시서·관련 이력·검증 기준만 읽는다. 이미 제공된 지침과 확인한 파일은 변경이 있을 때만 다시 읽는다.
- **코드 탐색** — 지시서의 담당 파일에서 시작해 호출부와 직접 의존하는 코드, 관련 테스트를 추적한다. 검색 결과는 파일명과 필요한 줄 위주로 확인한다. 원인이나 영향 범위가 불분명할 때만 탐색을 넓힌다.
- **구현** — 한 세션에서는 지정된 ID에 집중한다. 확정된 설계를 따르고, 실제 코드와 충돌하거나 사용자 결정이 필요한 부분만 설명한다. 무관한 리팩터링과 일괄 포맷 변경은 피한다.
- **검증** — 관련 테스트와 `node_modules/.bin/tsc.cmd -p tsconfig.build.json --noEmit --pretty false`를 실행한다. 권한·오류 처리·동시성 등 담당 작업의 필수 검증은 유지한다. 실패하면 해당 사례와 관련 로그부터 확인한다. 전체 빌드와 통합 테스트는 QA 단계 또는 변경 영향상 필요할 때 실행한다.
- **기록과 보고** — 진행 상황과 작업 이력은 간결하게 작성한다. 최종 답변에서는 핵심 결과와 사용자 판단이 필요한 사항을 먼저 정리하고, [작업 종료 절차](#작업-종료-절차)에 따라 마지막에 기존 코드와 변경한 코드를 자세히 비교한다. 전체 코드나 로그는 요청이 있을 때만 첨부한다.

### 작업별 브랜치

| 작업 ID | 에이전트가 생성할 브랜치 |
|---|---|
| A1 | `feat/a1-auth-bff` |
| A2 | `feat/a2-auth-cookies` |
| A3 | `feat/a3-session-store` |
| A4 | `feat/a4-token-refresh` |
| A5 | `feat/a5-session-revocation` |
| A6 | `feat/a6-kakao-oauth` |
| A7 | `feat/a7-redis-sessions` |
| A8 | `feat/a8-backend-migration` |
| QA | `feat/auth-integration-qa` |

### 새 에이전트에 전달할 문장

> A1 작업 진행해

저장소 루트의 `AGENTS.md`가 이 요청을 이 문서로 연결한다. 다른 기능은 **A1**을 해당 ID로 바꾸고, 통합 검증은 “인증 QA 작업 진행해”라고 요청한다. A7과 A8은 운영 환경과 이관 일정이 준비된 시점에 배정한다.

## 확정된 설계와 범위

| 영역 | 적용 원칙 |
|---|---|
| 인증 BFF | **BFF는 요청 중계와 브라우저 쿠키 처리만 담당한다.** Next.js의 `/api/auth/*`에서 요청·응답 형식을 확인하고 화면에 필요한 필드만 반환한다. 로그인·재발급·로그아웃 모두 같은 Next.js 프로세스에서도 백엔드 API로 HTTP 요청을 보낸다. |
| 일반 서비스 API | 상품·게시글·댓글·프로필·업로드·검색·다운로드·신고는 서비스 API를 직접 호출한다. 로그인 필요 여부와 BFF 경유 여부는 별개다. 권한·소유권은 백엔드에서 검증한다. |
| 백엔드 | 현재 Next.js Route Handler가 백엔드 역할도 한다. 이후 Express 또는 NestJS로 이관한다. DB·세션 저장소 접근, 계정 상태·권한 확인, JWT 검증·발급·재서명, 발급자 판단, 세션 회전·폐기는 모두 백엔드가 담당한다. |
| 브라우저와 SSR | 인증이 필요한 CSR 서비스 요청은 `privateApi`와 쿠키를 사용한다. 일반 로그인·재발급은 자체 재시도 루프가 생기지 않도록 별도 요청으로 보낸다. SSR 내부 HTTP 요청은 서버에서 읽은 액세스 토큰을 신뢰하는 서비스 API에만 명시적으로 전달한다. |
| 세션 저장소 | 현재 `Map`은 동시 재발급과 `familyId`·`jti` 검증용이다. 운영 저장소 후보는 Redis 또는 AWS ElastiCache다. PostgreSQL 세션 테이블 재도입이나 주기적인 정리 Cron은 이번 범위에서 제외한다. |
| 프론트 상태 | HttpOnly 쿠키와 React Query를 사용한다. Redux 토큰 저장·전역 Authorization 설정을 재도입하지 않는다. |
| 이번 범위 밖 | 실제 결제 연동, 성능 측정·최적화, 전체 API의 BFF 전환, 모든 페이지로 Proxy 확대, 실제 배포 및 인프라 생성. |

### 요청 흐름

```text
일반 로그인   브라우저 → Next BFF POST /api/auth/login → HTTP POST /api/authlogin → 계정 DB·세션 저장소
인증 필요 작업 브라우저 → privateApi → 서비스 API → 세션·소유권 확인
401 복구     privateApi → Next BFF POST /api/auth/restore → HTTP POST /api/user/restore → 쿠키 갱신 → 원 요청 1회 재실행
로그아웃      브라우저 → Next BFF POST /api/auth/logout → HTTP POST /api/authlogout → 쿠키·개인 캐시 정리
```

일반 로그인과 재발급은 위 흐름을 사용한다. 로그아웃은 아직 발급자에 따라 로컬 함수 또는 외부 HTTP 호출을 사용하며 A5에서 전환한다.

### 로그인·재발급·로그아웃의 서버 간 인증

- **현재 결정은 `AUTH_BFF_SECRET` 유지다.** A8에서 이관 방식을 비교해 보고한 뒤 사용자가 변경을 명시적으로 선택할 때까지 이 정책을 유지한다. 동일 도메인이나 내부망을 선택해도 키 정책은 별도로 결정한다.
- A1·A4·A5는 `EXPRESS_BACKEND_URL`에 지정한 백엔드로만 `Authorization: Bearer <AUTH_BFF_SECRET>`을 보낸다. 서버에서 헤더를 직접 생성하고 리다이렉트를 거부한다. 브라우저의 인증 헤더·쿠키 전체를 전달하지 않는다.
- 백엔드는 서버 키를 먼저 확인한다. 키가 없거나 틀린 요청은 `403 BFF_REQUIRED`로 거부하고 DB 조회·세션 변경 전에 종료한다. 서버 설정 누락이나 키 거부는 BFF에서 서비스 장애(`503`)로 처리한다. 장애 시 BFF가 인증이나 세션 처리를 직접 수행하지 않는다.
- 서버 키는 호출 서버를 인증한다. 재발급·로그아웃 대상 세션은 BFF가 HttpOnly 쿠키에서 읽어 요청 본문에 담은 `refreshToken`으로 백엔드가 확인한다. 서버 키와 토큰 원문은 브라우저 응답 JSON과 로그에서 제외한다.

## 현재 코드에서 이어받을 내용

- **일반 인증** — [로그인 BFF](../src/app/api/auth/login/route.ts)는 서버 설정 `EXPRESS_BACKEND_URL`의 `/api/authlogin`으로 아이디와 비밀번호만 중계한다. 현재 [로그인 백엔드](../src/app/api/authlogin/route.ts)는 Next.js Route Handler다. 계정 조회, bcrypt 검증, 탈퇴 상태 판단, 세션 또는 탈퇴 결정 토큰 발급을 담당한다. 두 경로의 [요청·응답 형식](../src/app/api/_lib/loginContract.ts)은 백엔드 이관 시에도 유지한다.
- **인증 검사** — [checkAuth](../src/libs/server/auth.ts)는 Bearer 헤더 또는 쿠키로 JWT를 검증한다. [checkActiveSession과 getAuthenticatedAccount](../src/libs/server/userAccount.ts)가 DB의 활성 상태와 `sessionVersion`을 확인한다. 일부 수정 API는 이미 조회한 작성자 레코드로 `isActiveSessionAccount`를 호출한다. 토큰 검증, 계정 상태, 리소스 소유권은 각각 확인한다.
- **CSR·Redux 정리 반영** — [privateApi](../src/libs/client/axiosIntercepotr.ts)는 같은 탭의 동시 401에 재발급 요청을 공유한다. [fetcher](../src/libs/client/fetcher.ts)의 `newAxios`는 기존 호출부를 위한 별칭이다. Redux Provider·스토어·의존성은 제거됐다. 카카오 일반 로그인은 성공 시 `{ ok: true }`만 반환하며 기존 회원의 자체 JWT를 `SocialUser`에 다시 기록하지 않는다. 과거 저장값 삭제는 수행하지 않았다.
- **회귀 방지** — 공개 가능한 `READY` 상품은 비로그인 SSR에서도 보인다. `PROCESSING`·`FAILED` 상품의 일반 상세 조회는 활성 작성자만 가능하고 그 외에는 404다. 작성자 전용 상품 조회 `?owner=1`과 프로필 목록 `?includeFailed=1`은 세션 만료 시 401을 반환한다. 다른 계정이면 각각 404와 403이다. 본인 프로필의 업로드 관리와 수동 재등록을 유지한다.
- **보류 사항** — 세션이 만료된 작성자가 실패·처리 중 상품 URL을 직접 새로고침하면 404가 나올 수 있다. 별도 SSR 복구 화면은 미구현이다. 홈에서 카드가 처음부터 표시되는 동작과 기존 SSR을 보존한다. 업로드 복구 Cron, 시간 경과 강제 실패, 추가 주기 조회를 도입하지 않는다.

## 기능별 배정표

| ID | 작업 | 선행 조건과 병행 범위 | 완료 판단 |
|---|---|---|---|
| A1 | 일반 로그인 BFF와 백엔드 분리 | 첫 작업 | 사용자·비밀번호 검증 1회, 탈퇴 대기 처리 유지 |
| A2 | 쿠키 옵션과 인증 요청 주소 정리 | A1 후. A3과 병행 가능 | 로그인·갱신·로그아웃 쿠키와 요청 대상 일치 |
| A3 | 세션 발급·회전 및 저장소 경계 | A1 후. A2와 병행 가능 | Map 기반 동시성 테스트와 저장소 계약 확정 |
| A4 | 재발급, Proxy, 세션 상태 확인 | A2·A3 후 | 동시 요청과 일시 장애에서 정상 세션 보호 |
| A5 | 로그아웃, 비밀번호 변경, 탈퇴 | A4 후 | 현재 기기와 전체 계정의 폐기 범위 검증 |
| A6 | 카카오 로그인 및 재인증 | A2·A3 후. A4와 병행 가능 | 일반 로그인과 목적별 재인증의 왕복 검증 |
| A7 | Redis·ElastiCache 운영 연결 | A3~A5 계약 확정 및 저장소 준비 후 | 재시작·복수 인스턴스·만료 검증 |
| A8 | Express 또는 NestJS 이관 | 사전 분석 보고 → 사용자 결정 → 이관 | 선택한 구조에서 BFF와 서비스 API의 외부 계약 보존 |
| QA | 통합 회귀 및 운영 준비 판정 | A1~A6 통합 후, A7·A8 반영 때 재실행 | 증거가 있는 통과 항목과 미확인 항목 구분 |

A1이 로그인 응답과 발급자 계약을 정하고 A2가 공통 쿠키 함수를 정리한다. A3은 토큰 처리와 저장소에 집중한다. A4는 A2가 수정한 Proxy와 인터셉터를 이어받는다. A6은 공통 함수의 호출부를 담당한다. 병행할 때 공통 함수의 추가 변경은 담당자와 먼저 맞춘다.

## 작업별 지시서

### A1. 일반 로그인 BFF와 백엔드 분리

**담당 파일** — [로그인 화면](../src/app/signin/page.tsx), [BFF](../src/app/api/auth/login/route.ts), [백엔드](../src/app/api/authlogin/route.ts), [HTTP 계약](../src/app/api/_lib/loginContract.ts), [토큰 발급](../src/app/api/_lib/tokenService.ts), [탈퇴 결정 쿠키](../src/app/api/_lib/deletionDecisionCookie.ts).

1. **일반 로그인은 항상 HTTP로 중계한다.** BFF는 요청 형식과 백엔드 응답 형식 확인, 요청 중계, 쿠키 처리, 브라우저 응답 변환만 담당한다. 같은 출처에서도 백엔드 함수를 직접 호출하거나 장애 시 로컬 인증으로 전환하지 않는다. 사용자 조회·비밀번호 검증·계정 상태 판단·세션 발급은 백엔드에서 한 번 수행한다.
2. BFF와 백엔드 양쪽에 동일한 서버 전용 `AUTH_BFF_SECRET`을 설정한다. BFF는 설정된 `EXPRESS_BACKEND_URL`에만 `Authorization: Bearer <AUTH_BFF_SECRET>`을 보내며 브라우저의 인증 헤더·쿠키를 전달하지 않는다. 백엔드는 키를 확인한 뒤 요청을 처리한다. 키와 주소는 환경별로 설정하며 키는 공개 환경변수와 저장소에 넣지 않는다.
3. 성공 응답은 `accessToken`, `refreshToken`, 초 단위 `acEx`·`reEx`다. 백엔드가 계정 ID·세션 버전·만료·refresh 발급자를 확정한다. 현재 Next는 `app`, 이관 후 Express는 `express`로 발급한다. BFF는 토큰 원문을 HttpOnly 쿠키에 그대로 설정하고 `{ success: true }`를 반환한다. 기존 `bindExpressTokens`는 Express 재발급 경로에서만 사용한다.
4. 탈퇴 대기 시 백엔드는 `423`과 `pendingDeletion`, `deletionRequestedAt`, `deletionScheduledAt`, `deletionExpired`, `decisionToken`을 반환한다. BFF는 기존 인증 쿠키를 지우고 `decisionToken`을 `accountDecisionToken` 쿠키에만 설정한다. 취소·최종 탈퇴 API가 결정 토큰과 신청 시각을 검증한다.
5. 백엔드의 `401 INVALID_CREDENTIALS`와 `403 ACCOUNT_DELETED`는 각각 자격 증명 불일치와 탈퇴 완료로 표시한다. 서버 키 거부(`403 BFF_REQUIRED`), 설정 누락, 통신 실패, 응답 형식 오류는 브라우저에 `503`으로 반환한다. 기존 `/api/login`은 저장소 내 활성 호출자가 없어 폐기했다.

**검증** — `authLogin.test.ts`에서 같은 출처와 다른 출처 모두 HTTP 중계 1회, 정상 쿠키 2개, 탈퇴 결정 쿠키 및 민감 정보 제외를 확인한다. `loginBackend.test.ts`에서 서버 키 없는 직접 호출 차단, 계정 조회·검증·발급 횟수, 계정 상태별 응답, 세션 호환을 검증한다.

### A2. 쿠키 정책과 요청 주소

**담당 파일** — [쿠키 함수](../src/app/api/_lib/authCookies.ts), [Proxy](../src/proxy.ts), [인터셉터](../src/libs/client/axiosIntercepotr.ts), `src/app/api/auth/{login,restore,logout}/route.ts`.

- 로그인·CSR 갱신·Proxy 갱신은 두 JWT의 `exp`를 각각 읽어 절대 시각 `Expires`를 설정한다. 일반 로그인에서는 백엔드가 준 `acEx/reEx`(초)도 상한으로 적용한다. 만료 정보는 쿠키 수명 계산에만 사용한다. 두 토큰 모두 유효한 미래 만료 시각이 있어야 기록한다.
- 발급과 삭제 모두 호스트 전용(Domain 생략), HttpOnly, 운영 Secure, SameSite=Lax, Path=/를 적용한다. 삭제 시 빈 값과 과거 만료 시각, Max-Age=0을 보낸다. 탈퇴 결정은 별도 `accountDecisionToken`과 10분 수명을 유지한다.
- 브라우저의 로그인·재발급·로그아웃은 기본 Axios로 현재 출처의 `/api/auth/*`를 호출한다. 일반 인증 서비스 요청과 재시도는 `privateApi`의 `NEXT_PUBLIC_API_URL`(미설정 시 현재 출처)을 따른다. 서버 전용 `EXPRESS_BACKEND_URL`은 로그인·재발급 BFF와 Proxy의 재발급·세션 상태 조회 대상이다. 로그아웃의 서버 간 계약은 A5에서 전환한다.
- **권장안**은 같은 공개 호스트에서 경로별로 Next BFF와 서비스 백엔드를 라우팅하는 방식이다. 별도 호스트에서는 `withCredentials`만으로 호스트 전용 쿠키가 공유되지 않는다. 쿠키 전송 범위, 자격증명을 허용할 정확한 CORS 출처, SSR의 신뢰 대상에 대한 명시적 토큰 전달, 상태 변경 요청의 Origin 검증을 함께 점검한다. 최종 배포 구조는 A8에서 결정한다.

**검증** — 로그인, CSR 갱신, Proxy 갱신, 로그아웃의 실제 응답 쿠키 속성을 비교한다. 프론트와 서비스의 주소를 다르게 둔 테스트에서도 로그인·재발급·로그아웃은 Next로, 일반 요청은 서비스로 향해야 한다.

### A3. Map 기반 세션 회전과 외부 저장소 준비

**담당 파일** — [토큰 서비스](../src/app/api/_lib/tokenService.ts), [발급자 분기](../src/app/api/_lib/expressSession.ts), [세션 버전](../src/libs/server/sessionVersion.ts).

- 로그인할 때마다 새 `familyId`를 부여한다. 같은 기기에서 다시 로그인해도 별도 세션이다. 재발급하면 `familyId`와 계정·버전은 유지하고 `jti`를 교체한다. access는 15분, refresh는 발급 또는 정상 회전부터 14일이다. 저장소의 만료 시각은 refresh JWT의 `exp`와 같다.
- [SessionStore](../src/app/api/_lib/sessionStore.ts)는 비동기 `create`·`check`·`rotate`·`revoke`를 제공한다. 호출부가 JWT 서명·용도, 계정 상태와 현재 버전을 검증한다. `check`는 읽기 전용이다. `rotate`는 저장된 계정·버전·만료·폐기 여부와 현재 `jti`를 한 번에 비교하고 교체한다. 서명을 먼저 완료한 뒤 교체에 성공한 요청에만 토큰을 반환한다. A7은 이 연산을 저장소에서 원자적으로 처리하고 [저장소 계약 테스트](../src/app/api/_lib/sessionStore.test.ts)를 재사용한다.
- 로컬 세션 기록이 있는 기존 `express` 토큰도 같은 규칙으로 회전한다. 폐기 기록은 만료까지 유지해 외부로 다시 보내지 않는다. 만료된 기록은 새 세션을 만들 때 최대 분당 한 번 정리한다. Map은 한 프로세스에서만 공유하며 재시작하면 로컬 세션은 재로그인이 필요하다.

| 회전 결과 | 처리 |
|---|---|
| `rotated` | 한 요청만 새 토큰을 받고 만료가 연장된다. |
| `duplicate` | 해당 `jti`를 사용한 시점부터 15초 미만의 중복 요청은 409로 거절한다. 여러 차례 회전해도 각 중복 판정 시간은 연장되지 않는다. 최신 세션과 쿠키를 유지한다. |
| `reused` | 아직 유효한 이전 토큰을 15초 이후에 다시 사용하면 그 로그인 세션만 폐기하고 401을 반환한다. 다른 로그인이나 계정 버전에는 영향이 없다. |
| `expired`·`revoked`·`invalid`·`missing` | 만료·폐기·불일치·기록 없음은 재발급을 거절한다. 만료된 이전 토큰으로 최신 세션을 폐기할 수 없다. 외부 발급자는 로컬 기록이 없을 때만 기존 Express 경로를 사용한다. |
| `unavailable` | 저장소 예외는 503으로 처리한다. 다른 저장소나 발급자로 전환하지 않고 쿠키를 유지한다. |

15초는 기존 재발급 코드에서 제안한 탭 간 경합 기준이다. 이 시간에도 이전 토큰에 새 토큰을 돌려주지 않는다. 15초 이상 지연된 정상 요청도 재사용으로 처리될 수 있다. A4에서 실제 탭·Proxy 경합과 클라이언트의 로그인 이동 처리를 확인한다.

**검증** — 첫 발급, 정상 회전, 동일 토큰 동시 요청, 이전 토큰 재사용, 만료, 폐기 후 재발급 거절, 다른 기기 세션 독립성을 확인한다. 만료와 저장소 오류를 구분한다.

### A4. 재발급 경로와 실패 처리

**담당 파일** — [재발급 BFF](../src/app/api/auth/restore/route.ts), [백엔드 재발급](../src/app/api/user/restore/route.ts), [세션 상태](../src/app/api/auth/session-state/route.ts), [Proxy](../src/proxy.ts), [인터셉터](../src/libs/client/axiosIntercepotr.ts).

- **재발급 BFF는 HTTP 중계와 쿠키 처리만 맡는다.** `POST /api/auth/restore`에서 `refreshToken`을 읽고 `AUTH_BFF_SECRET` 인증 헤더와 함께 `POST /api/user/restore`로 보낸다. 백엔드가 서버 키, 사용자 세션, 계정 상태·버전을 검증하고 A3 규칙으로 회전한다. BFF는 성공 시 백엔드가 발급한 토큰으로 쿠키를 갱신한다.
- 로그인·재발급·Proxy가 [서버 간 요청과 키 검증](../src/app/api/_lib/authBackend.ts)을 공유한다. `POST /api/user/restore`는 `{ refreshToken }`을 받아 성공 시 `{ accessToken, newRefreshToken }`을 반환한다. 브라우저 JSON에는 `{ success: true }`만 보낸다. 기존 GET 호출자는 없어 폐기했다.
- Proxy는 기존 경로에서 access 쿠키가 없거나 JWT의 만료 시각이 지났거나 잘못된 경우 갱신한다. 만료 정보는 갱신 시점 판단에만 쓴다. 새 쿠키를 현재 SSR 요청에도 반영한다. 로그인·가입 페이지의 `POST /api/auth/session-state`도 서버 키가 필요하다. refresh가 있으면 [계정 확인](../src/app/api/_lib/sessionAccount.ts)과 저장소의 읽기 전용 `check`를 거친다. refresh가 없을 때만 access로 판단한다.
- 재발급과 상태 조회의 실패 응답은 `Set-Cookie`를 보내지 않는다. 늦은 응답이 다른 탭의 새 로그인을 지울 수 있기 때문이다. 인증 종료가 확인되면 공개 페이지는 그 SSR 요청에서 인증 쿠키를 제외하고, 관리자 페이지는 로그인으로 이동한다. 브라우저의 기존 쿠키는 만료·새 로그인·명시적 로그아웃까지 남을 수 있다.

| 상황 | 처리 및 검증 |
|---|---|
| 보호 API의 401 | 재발급 성공 후 원 요청 1회 재실행. 권한 거부 403과 비공개 404는 재발급 대상에서 제외 |
| 만료·폐기가 확인된 refresh | 해당 세션 종료. 백그라운드 요청의 `redirectOnAuthFailure: false` 존중 |
| 탈퇴 대기·비활성 | 계정 정책에 맞게 인증 종료. 탈퇴 의사 확인 흐름 보존 |
| 저장소·인증 서버 장애 | BFF는 503을 반환한다. 503·네트워크 오류 모두 로그인 이동 없이 호출부에 전달한다. Proxy는 503과 재시도 안내를 표시한다. |
| 동시 회전 충돌 | 409로 최신 세션을 보존한다. 충돌한 요청은 자동으로 다시 쓰지 않는다. Proxy는 다시 시도할 수 있는 안내를 표시한다. |

**검증** — BFF와 Proxy의 정상 재발급, 같은 출처에서의 HTTP 중계, 키 누락·불일치 시 유효한 refresh로도 회전이 거부되는지 확인한다. 서버 키 오류 시 기존 쿠키를 유지한다. 두 탭 동시 갱신, Proxy와 CSR 경합, 401 재시도 후 재차 401, 갱신 중 로그아웃, 일시 장애 후 복구를 확인한다. 탭 간 동시성은 단일 실행 환경의 Jest 검사와 별도로 브라우저에서 확인한다.

### A5. 로그아웃과 계정 변경

**담당 파일** — [로그아웃 BFF](../src/app/api/auth/logout/route.ts), [백엔드 로그아웃](../src/app/api/authlogout/route.ts), [브라우저 캐시](../src/libs/client/logout.ts), [비밀번호 변경](../src/app/api/user/password/route.ts), [재설정](../src/app/api/find/reset-password/route.ts), [탈퇴](../src/app/api/user/deletion/route.ts), [탈퇴 취소](../src/app/api/user/deletion/cancel/route.ts).

- **로그아웃 BFF는 HTTP 중계와 쿠키 처리만 맡는다.** `POST /api/auth/logout`에서 쿠키의 `refreshToken`이 있으면 A4의 공통 함수를 사용해 `AUTH_BFF_SECRET` 인증 헤더와 함께 `POST /api/authlogout`으로 보낸다. 백엔드가 서버 키와 토큰을 검증하고 발급자에 따라 세션을 폐기한다.
- 현재 일반 로그아웃은 백엔드 폐기 실패도 성공으로 응답할 수 있다. 브라우저 쿠키 삭제와 서버 폐기 결과를 구분한다. 이미 발급된 자체 access JWT는 만료까지 최대 15분 유효할 수 있다.
- 비밀번호 재설정은 `sessionVersion`을 증가시키고, 설정 화면의 비밀번호 변경은 기존 버전을 확인한 뒤 비밀번호만 바꾼다. 탈퇴 취소 시 과거 세션의 재활성 여부도 확인한다.
- **미결 정책**은 일반 로그아웃 직후 access까지 즉시 무효화할지, 비밀번호 변경 후 현재 기기를 유지할지다. 선택지와 영향을 먼저 제시한다. 사용자 단위 버전 증가는 모든 기기에 영향을 준다. 기기별 즉시 폐기는 access에 세션 식별자와 보호 API의 폐기 확인이 필요하다.

**검증** — 같은 출처에서도 HTTP로 로그아웃을 중계하고, 키 누락·불일치 시 유효한 refresh로도 세션이 폐기되지 않는지 확인한다. 서버 폐기 실패와 쿠키 삭제 결과를 각각 검증한다. 두 기기, 재로그인, 비밀번호 변경·재설정, 탈퇴 신청·취소, 연속 로그아웃을 조합한다. 로그아웃 후 다른 계정이 이전 계정의 이메일·업로드·비공개 상품 캐시를 볼 수 없어야 한다.

### A6. 카카오 OAuth

**담당 파일** — [로그인 시작](../src/app/_components/snsSign.tsx), [콜백](../src/app/kakaoHandler/page.tsx), [Kakao API](../src/app/api/oauth/kakao/route.ts), [계정 연결](../src/app/api/oauth/link/route.ts), [목적별 증명](../src/libs/server/userDeletion.ts).

- 현재 일반 로그인 시작 URL에는 브라우저에 결속된 일회성 `state`가 없다. 이메일 변경·탈퇴 재인증은 별도 목적의 서명된 `state`를 이미 사용한다. 일반 로그인 시작과 콜백 검증을 추가할 때 각 목적을 구분한다.
- 현재 `/api/oauth/kakao`와 `/api/oauth/link`가 쿠키를 직접 설정한다. 이관 시에도 브라우저 쿠키를 Next 인증 계층에서 다루도록 경계를 기록한다. 기존 콜백 URL과 계정 연결 계약을 보존한다.
- `NEXT_PUBLIC_KAKAO_CLIENT_SECRET`을 서버 전용 설정으로 전환할 때 배포 환경의 설정 순서를 확인한다. 변수 이름만으로 실제 노출을 단정하지 않는다. 기존 DB 토큰 값 정리는 별도 데이터 작업으로 분리한다.

**검증** — 기존·신규 회원, 동일 이메일 계정 연결, 사용자 취소, 상태값 누락·만료·재사용 거부, 탈퇴 대기, 이메일 변경·탈퇴 재인증을 확인한다. 일반 성공 응답에 JWT 원문이 없어야 한다.

### A7. 외부 세션 저장소 연결 — 인프라 준비 후

**담당 범위** — A3의 저장소 구현, 운영 설정, 저장소 통합 테스트. Redis 또는 ElastiCache 구성과 접속 환경을 확인한 뒤 진행한다.

- 만료 시각에 맞춘 TTL, 원자적 회전, 기기별 폐기, 장애 응답을 구현한다. 외부 저장소 장애 시 인스턴스별 Map으로 조용히 전환하지 않는다.
- 기존 Map 세션 전환 시 재로그인 허용 여부와 배포·롤백 절차를 정한다. 운영 비밀값은 문서나 로그에 기록하지 않는다.
- **완료 기준** — 인스턴스 A 로그인 → B 재발급 → A 프로세스 재시작 → 다른 인스턴스에서 로그아웃과 폐기 확인까지 검증한다. Map만으로 통과한 테스트는 이 검증을 대신할 수 없다.

### A8. 백엔드 이관 — 별도 일정

**담당 범위** — Express 또는 NestJS의 인증·서비스 API, Next BFF의 백엔드 연결부, 공개 경로 라우팅.

#### A8 사전 분석

이관 시점의 코드, 배포 환경, 팀의 운영 여건과 예상 트래픽을 먼저 확인한다. 확인되지 않은 조건은 가정으로 표시하고 어떤 조건에서 권장안이 달라지는지 설명한다. BFF는 요청 중계와 브라우저 쿠키 처리만 맡고 인증·세션 처리는 백엔드가 담당한다는 원칙을 모든 후보에 적용한다.

1. **도메인과 라우팅** — 단일 공개 호스트(`www.imagemarket.com`)에서 리버스 프록시로 경로를 분리하는 방식과 API 서브도메인(`api.imagemarket.com`)을 분리하는 방식을 비교한다. 각 안에서 브라우저·Next BFF·백엔드 간 요청 흐름과 외부에 공개되는 경로를 그림으로 보여준다. 특히 공개 서비스 경로와 겹치는 `/api/user/restore` 등 인증 전용 API의 직접 접근을 어떻게 제한할지 설명한다.
2. **서버 간 인증** — 내부망·방화벽으로 BFF만 접근하도록 제한하는 방식, 네트워크 제한과 `AUTH_BFF_SECRET`을 병행하는 방식, mTLS나 플랫폼의 서비스 계정 인증으로 대체하는 방식을 비교한다. 각 안의 전제 조건, 내부 호출자 식별, 설정 오류·키 유출 시 영향, 키·인증서 교체와 장애 대응을 다룬다.
3. **백엔드와 운영** — Express와 NestJS의 장단점을 현재 코드 재사용, 이관 난이도, 테스트, 유지보수 관점에서 비교한다. 배포 구조별로 쿠키 범위, CORS·CSRF, SSR·Proxy, 독립 배포와 확장, 지연 시간, 운영 비용, 기존 세션 호환성, 단계적 전환과 롤백을 함께 평가한다.
4. **대표 서비스 사례** — 이관 시점에 공개 자료를 조사해 여러 대표 사이트가 실제로 채택한 방식과 선택 배경을 소개한다. 공식 기술 블로그·아키텍처 문서·발표 자료를 우선하고 각 사례에 출처 링크와 공개 시점을 붙인다. 공개 URL만으로 내부망이나 서버 인증 방식을 추정하지 않는다. 확인 가능한 사실과 Image Market에 적용할 때의 차이를 구분한다.
5. **프로젝트 권장안** — 후보별 장점·단점·적합 조건을 같은 기준의 비교표로 정리한다. Image Market에 권장하는 조합과 근거, 대안 선택 시 달라지는 비용과 위험을 설명한다. 사용자가 선택할 항목을 백엔드 프레임워크, 도메인·라우팅, 인증 API 접근 범위, `AUTH_BFF_SECRET` 유지·대체·제거로 구분해 제시한다.

**보고 후 사용자 결정을 기다린다.** 권장안이나 A2의 기존 권고를 확정안으로 간주하지 않는다. 사용자가 이관 방식을 결정하기 전에는 코드·환경변수·라우팅·인프라를 변경하지 않는다.

#### A8 사용자 결정 후 이관

- 사용자가 선택한 방식과 근거를 작업 이력에 기록하고 공통 브랜치 생성 절차를 따른다. 서버 간 인증 정책을 변경하기로 했다면 기존 보호를 해제하기 전에 선택한 접근 제한이 실제로 적용되는지 검증한다.
- A1~A6에서 확정된 성공·오류 응답, 쿠키 책임, 사용자 ID·세션 버전·만료 및 로그아웃 계약을 기준으로 이관한다. A7의 저장소와 발급자 호환을 확인한다.
- 브라우저에서 로그인·재발급·로그아웃은 Next BFF로, 일반 서비스 요청은 백엔드로 향하는지 네트워크 기록으로 확인한다. 서버 간 토큰 전달용 API의 접근 범위와 사용자용 API를 구분한다.
- **완료 기준** — 동일한 기능 테스트를 기존 Next 백엔드와 이관 대상에 실행한다. 전환 중 기존 세션 유지 또는 재로그인 정책, 실패 시 복귀 방법을 남긴다. 기존 경로는 사용처 확인 후 정리한다.

## QA와 다음 세션 인수인계

### 작성 시점에 실행한 기준 검증

Windows PowerShell에서 저장소 루트 기준으로 실행했다. 아래 Jest 명령은 **17개 스위트, 98개 테스트 통과**, 배포용 TypeScript 검사는 **오류 0건**이었다. 테스트 개수는 기준 기록이며 새 테스트가 추가되면 달라진다.

```powershell
node_modules/.bin/jest.cmd --runInBand --silent authLogin.test kakaoLogin.test signin.test logout.test axiosIntercepotr.test src/libs/server/auth.test productVisibility.test uploads.test productEmail.test profileEmail.test productImageRecovery.test UserMasnoryProducts.test ProfilePage.test commentRoutes.test moderationRoutes.test moderationAccess.test
node_modules/.bin/tsc.cmd -p tsconfig.build.json --noEmit --pretty false
```

기능별로 관련 테스트를 선택하고, 아직 없는 장애·동시성 사례는 담당 작업에서 보완한다. 통합 후 `npm.cmd run build`와 `git diff --check`를 실행한다. 빌드는 `tsconfig.build.json`을 사용한다. 저장소 전체 타입 검사와 별도로 기록한다. 이 문서 작성 시 전체 빌드, 실계정 로그인, 운영 DB·Redis·외부 OAuth 검증은 수행하지 않았다.

### 실제 환경에서 확인할 항목

| 시나리오 | 기대 결과 |
|---|---|
| 비로그인 홈·공개 상품 새로고침 | 카드와 공개 상세가 표시되고 불필요한 로그인 이동이 없다. |
| 본인과 다른 계정으로 프로필 진입 | 이메일·실패 목록·업로드 관리·수정 권한은 소유자에게만 제공된다. |
| 세션 만료 후 업로드·수정·댓글 작성 | 갱신 후 변경이 한 번만 반영된다. 실패 시 입력값과 재시도 동선을 확인한다. |
| 실패·처리 중 상품 | 작성자 전용 요청의 401 복구와 일반 상세의 비공개 404를 구분한다. 만료 상태 직접 새로고침은 보류 사항으로 기록한다. |
| 관리자와 일반 사용자의 신고 화면 | 관리자 전용 목록·증거 조회와 처리 권한을 계정별로 확인한다. |
| 로그아웃 후 다른 계정 로그인 | 이전 계정의 비공개 화면·캐시가 남지 않는다. 다른 기기에는 A5의 확정 정책이 적용된다. |
| 다중 탭·서버 재시작·외부 장애 | A4와 A7의 구분에 따라 세션 유지, 오류 안내, 중복 재발급 결과를 기록한다. |

이 문서는 인증 작업 범위를 다룬다. 이미지 업로드 티켓 마이그레이션, S3 임시 파일 수명 주기, 운영 권한 등 별도 배포 과제는 [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md)의 5~6절을 참고한다.

## 작업 종료 절차

1. 담당 기능의 검증을 마친 뒤 아래 **작업 이력**에 해당 ID의 결과를 기록한다. 재작업이면 기존 이력 뒤에 후속 결과를 추가한다. 변경된 동작과 충돌하는 이 문서의 현재 상태 설명도 함께 갱신한다.
2. 구현과 검증을 마치면 `검토 대기`, 확인할 부분이 남으면 `부분 완료`, 더 진행할 수 없으면 `차단`으로 표시한다. 미실행 검증과 사유를 적고 사용자의 검토·병합 여부를 추정하지 않는다.
3. `git diff --check`와 `git status --short --branch`로 문서와 코드 변경, 새 파일, 현재 브랜치를 확인한다. 실행한 명령과 결과가 기록과 일치하는지 대조한다.
4. **사용자에게 결과를 설명하고 검토를 기다린다.** 무엇이 왜 바뀌었는지 실제 사용자 동작을 기준으로 설명한다. 작업 브랜치, 주요 파일, 검증 결과, 남은 문제, 사용자가 결정할 사항과 다음 작업 ID를 포함한다. 선택이 필요하면 각 선택의 영향과 권장안을 제시한다. 다음 작업은 사용자가 별도로 지정할 때 시작한다.
5. **최종 답변의 마지막에 ‘기존 코드와 변경한 코드 비교’ 절을 작성한다.** 사용자가 따로 요청하지 않아도 작업 시작 시점의 코드와 실제 변경 내용을 대조해 주요 기능별로 자세히 설명한다. 시작 전에 이미 있던 미커밋 변경은 이번 작업과 구분한다.
   - 관련 파일과 함수명을 밝히고, 핵심 조건문이나 호출부를 짧게 발췌해 변경 전후를 나란히 보여 준다. 새로 추가하거나 삭제한 경로는 이전에 누가 그 역할을 했는지, 변경 후에는 어떻게 처리하는지 설명한다.
   - 같은 사용자 행동을 기준으로 기존 실행 순서와 결과, 변경 이유, 새 실행 순서와 결과를 설명한다. 오류나 동시 요청 처리가 달라졌다면 구체적인 사례로 응답 상태, 쿠키, 재시도, 화면 이동의 차이를 짚는다.
   - 기존부터 유지한 동작과 이번에 달라진 동작을 구분하고, 관련 테스트에서 확인한 결과와 남은 한계를 연결해 설명한다. 코드 변경이 없는 QA는 검증한 기존 동작과 발견한 문제를 비교해 설명한다.

## 작업 이력

초기 기준은 `385b32a`다. 각 에이전트는 아래 형식으로 이 절 끝에 기록을 추가한다. 병행한 작업은 다른 ID의 기록도 보존한다.

```text
### YYYY-MM-DD · 작업 ID · 상태
- 작업 브랜치와 시작 시점의 기준 커밋
- 변경한 파일, 이유, 사용자에게 달라지는 동작
- 브라우저 ↔ BFF ↔ 백엔드 계약 변경
- 실행한 검증과 결과, 실제 환경에서 확인한 내용
- 미검증 항목과 사유, 사용자 결정이 필요한 사항
- 다음 담당 ID와 선행 변경
```

### 2026-12-24 · A1 · 초기 구현 (아래 HTTP 중계 재작업으로 대체)

- `feat/a1-auth-bff` · 기준 `16562ce`. 같은 출처 또는 `EXPRESS_BACKEND_URL` 미설정 환경에서는 Next 서버 함수를 직접 호출해 동일 프로세스로 보내던 HTTP 요청을 없앴다. 백엔드가 로그인당 계정 조회·비밀번호 검증·계정 상태 판단·세션 발급을 맡는다. 별도 출처에서는 기존 HTTP 경계를 사용한다.
- 브라우저의 `POST /api/auth/login`은 성공 시 HttpOnly 쿠키 2개와 `{ success: true }`를 반환한다. `400`은 입력 오류, `401`은 자격 증명 불일치, `403`은 탈퇴 완료, `423`은 탈퇴 대기, `503`은 백엔드 실패다. `423`은 요청일·예정일·유예기간 종료 여부를 반환하고, BFF가 서명된 `accountDecisionToken` 쿠키를 설정한다. 브라우저 JSON 및 오류 로그에는 토큰과 비밀번호를 포함하지 않는다.
- A3 발급자 계약. Next 서버 함수는 현재 계정 `sessionVersion`의 토큰을 발급하며 refresh 발급자는 `app`이다. Express 성공 응답은 숫자 `userId`·`sessionVersion`과 `accessToken`·`refreshToken`을 제공한다. `acEx`·`reEx`가 있으면 쿠키 만료를 JWT 잔여 시간과 해당 값 중 더 짧은 값으로 설정한다. Express 토큰의 계정·버전·서명을 확인하고 만료와 세션 식별자를 보존하며 refresh 발급자를 `express`로 지정한다. 기존 `express` 쿠키 가운데 로컬 Map에 가족이 있는 경우 로컬 회전을 유지한다.
- Express의 `423` 응답 계약은 `pendingDeletion: true`, `deletionRequestedAt`, `deletionScheduledAt`, `deletionExpired`, `decisionToken`이다. BFF는 결정 토큰의 서명·용도·요청일을 검증하고 화면용 필드와 쿠키만 브라우저에 보낸다. 외부 응답의 `Set-Cookie`는 전달하지 않는다.
- 저장소에서 `/api/login`은 주석 처리된 모의 호출만 확인했다. Next의 `/api/authlogin` 호출자는 로그인 BFF였으며, 같은 출처에서는 서버 함수로 전환했다. 두 Next Route Handler를 제거했다. 외부 클라이언트 사용 여부는 배포 전 확인하고, 사용처가 확인되면 먼저 BFF로 전환한다. 별도 Express를 연결할 때는 위 계약을 적용하고 `/api/authlogin`을 BFF에서만 접근할 수 있게 제한한다.
- 로그인·카카오·로그아웃·401 복구·인증 테스트 7개 스위트 39개 통과. `next typegen`으로 경로 타입을 갱신하고 남은 이전 경로 생성 파일 두 개를 정리했다. 배포용 TypeScript 검사, 변경된 서버 파일 ESLint, `git diff --check` 통과.
- 실계정 로그인, 운영 DB·Express 연동, 전체 빌드는 QA/이관에서 확인한다. 다음 작업은 A2 쿠키·요청 주소 정리 또는 A3 세션 발급·회전 경계다.

### 2026-12-25 · A1 HTTP 중계 재작업 · 검토 대기

- `feat/a1-auth-bff` · 기준 `16562ce`. 사용자가 지정한 HTTP 경계를 복구했다. [BFF](../src/app/api/auth/login/route.ts)는 항상 [로그인 백엔드](../src/app/api/authlogin/route.ts)로 중계한다. 동일 출처의 직접 함수 호출 분기와 BFF의 JWT 재서명을 제거했다. 백엔드 이관 후에도 위 [A1 계약](#a1-일반-로그인-bff와-백엔드-분리)을 유지한다.
- 백엔드는 서버 키를 먼저 확인하고 계정 조회와 비밀번호 검증을 한 번 수행한다. 성공 시 발급한 토큰의 수명(15분·14일)을 쿠키 설정용으로 함께 반환한다. 탈퇴 대기 시 결정 토큰을 발급한다. 브라우저에는 BFF가 설정한 쿠키와 화면용 응답만 전달한다.
- 로컬의 Git 제외 파일 `.env.local`에 서버 전용 `AUTH_BFF_SECRET`을 생성했다. 다른 환경에는 해당 환경용 키를 BFF와 백엔드에 동일하게 설정하고 `EXPRESS_BACKEND_URL`을 지정해야 한다.
- `node_modules/.bin/jest.cmd --runInBand --silent authLogin.test loginBackend.test kakaoLogin.test signin.test logout.test axiosIntercepotr.test src/libs/server/auth.test` 8개 스위트 49개 통과. `next typegen`, 배포용 TypeScript 검사, 변경 서버 파일 ESLint, `git diff --check` 통과.
- 로컬 HTTP 서버에 두 핸들러를 연결하고 계정 조회와 쿠키 저장소를 테스트용으로 대체했다. 키 없는 직접 호출은 조회 없이 403, BFF를 통한 성공·비밀번호 오류·탈퇴 대기·탈퇴 완료는 요청당 조회 1회와 각각 200·401·423·403을 확인했다.
- 실계정·운영 DB·별도 Express 연동은 해당 환경에서 확인할 항목이다. 전체 빌드는 통합 QA에서 진행한다. 다음 작업은 A2(쿠키·요청 주소) 또는 A3(세션 발급·회전)다.

### 2026-12-27 · A2 쿠키 정책과 요청 주소 · 검토 대기

- `feat/a2-auth-cookies` · 기준 `d63c183`. 로그인·CSR·Proxy의 발급과 로그아웃·세션 거부·탈퇴의 삭제 옵션을 통일했다. 재발급 요청에서 서비스 기본 주소를 제거했다. [A2 지시서](#a2-쿠키-정책과-요청-주소)에 주소별 역할과 배포 권장안을 기록했다.
- `NEXT_PUBLIC_API_URL=https://service.example.test`로 설정하고 `node_modules/.bin/jest.cmd --runInBand --silent authCookies.test authLogin.test loginBackend.test kakaoLogin.test signin.test logout.test axiosIntercepotr.test src/libs/server/auth.test` 실행. 9개 스위트 53개 통과. DB와 외부 HTTP를 대체해 Next 응답의 Set-Cookie, 짧은 JWT 수명, 만료 정보 오류, 인증 요청 경로와 일반 요청 재시도를 확인했다.
- 배포용 TypeScript 검사와 `git diff --check` 통과. 변경 파일 ESLint 오류 0건, 기존 인터셉터의 로그인 이동(`window.location.href`) 경고 1건. 실제 도메인 간 브라우저 쿠키 전송·운영 DB·Express 연동은 배포 환경에서, 전체 빌드는 통합 QA에서 검증한다. 다음 작업은 A3다.

### 2026-12-29 · A3 Map 기반 세션 회전 · 검토 대기

- `feat/a3-session-store` · 기준 `c99bf6e`. [저장소](../src/app/api/_lib/sessionStore.ts)와 [토큰 발급](../src/app/api/_lib/tokenService.ts)을 분리하고 [발급자 분기](../src/app/api/_lib/expressSession.ts)의 직접 Map 접근을 제거했다. 회전·재사용·폐기 범위와 15초 판정 기준은 [A3 지시서](#a3-map-기반-세션-회전과-외부-저장소-준비)에 기록했다.
- 로그인과 로그아웃은 저장소 작업 완료를 기다린다. 기존 재발급 성공 형식은 유지한다. 재발급 경로와 Proxy는 중복 409·저장소 장애 503에서 쿠키를 덮어쓰거나 지우지 않는다. 만료된 이전 토큰은 갱신된 세션에 영향을 주지 않는다.
- `node_modules/.bin/jest.cmd --runInBand --silent sessionStore.test authCookies.test authLogin.test loginBackend.test kakaoLogin.test signin.test logout.test axiosIntercepotr.test src/libs/server/auth.test` 10개 스위트 68개 통과. 12개 동시 회전 중 1개 성공, 연속 회전 후 지연 요청, 재사용·만료·폐기·다른 기기 독립성, 저장소 장애와 복구를 확인했다. 배포용 TypeScript 검사, 변경 파일 ESLint, `git diff --check` 통과.
- `npm.cmd test -- --runInBand --silent` 전체 41개 스위트 중 35개 통과, 테스트 226개 통과·14개 실패. 실패한 `productDetail.test.tsx`, `BoardDetail.test.tsx`, `uploadImage.test.tsx`, `Boards.test.tsx`, `timeForToday.test.ts`, `src/app/api/test.ts`를 기준 커밋에서 별도 실행해 동일한 6개 스위트·14개 실패를 재현했다. 마지막 파일에는 테스트가 없다. A3에서 해당 파일은 변경하지 않았다.
- 다음은 A4다. HTTP 중계·서버 키 적용, `session-state`의 저장소 조회, 409·503 이후 클라이언트 로그인 이동과 Proxy 화면 처리는 남아 있다. 실제 브라우저 다중 탭·운영 DB·Express는 해당 환경에서, 외부 저장소와 복수 인스턴스는 A7에서, 전체 빌드는 통합 QA에서 확인한다.

### 2026-12-29 · A4 재발급 경로와 실패 처리 · 검토 대기

- `feat/a4-token-refresh` · 기준 `ca347df`. [재발급 BFF](../src/app/api/auth/restore/route.ts)와 [Proxy](../src/proxy.ts)가 [같은 HTTP 요청](../src/app/api/_lib/restoreSession.ts)을 보낸다. [백엔드](../src/app/api/user/restore/route.ts)가 서버 키를 먼저 확인한 뒤 계정 상태·버전을 검증하고 A3 규칙으로 회전한다. 계약과 쿠키 처리 기준은 [A4 지시서](#a4-재발급-경로와-실패-처리)에 반영했다.
- [인터셉터](../src/libs/client/axiosIntercepotr.ts)는 같은 탭의 401을 한 번의 갱신으로 처리하고 성공한 경우에만 원 요청을 한 번 재실행한다. 갱신 중 [로그아웃](../src/libs/client/logout.ts)을 시작하면 같은 탭의 재실행을 중단한다. Web Locks 지원 환경에서는 다른 탭의 진행 중인 CSR 갱신까지 기다려 로그아웃 쿠키를 마지막에 쓴다. 미지원 환경에서는 같은 탭에만 적용된다. Proxy의 응답 순서는 브라우저 잠금 대상에서 제외된다.
- `NEXT_PUBLIC_API_URL=https://service.example.test`로 `node_modules/.bin/jest.cmd --runInBand --silent sessionStore.test authCookies.test authLogin.test loginBackend.test kakaoLogin.test signin.test logout.test axiosIntercepotr.test src/libs/server/auth.test` 실행. 10개 스위트 95개 통과. 배포용 TypeScript와 변경 테스트 타입 검사, `git diff --check` 통과. 변경 파일 ESLint 오류 0건, 인증 종료 시 로그인 페이지를 새로 여는 `window.location.assign` 경고 1건.
- 계정 조회를 대체한 로컬 HTTP 서버에 실제 핸들러와 Proxy를 연결했다. 같은 출처의 헤드리스 Chrome 두 탭 및 Proxy·CSR 경합에서 각각 200·409 한 건씩, 지연된 409 이후 최신 쿠키 유지, 503 후 정상 복구, 같은 탭과 다른 탭의 갱신 중 로그아웃 후 쿠키가 남지 않음을 확인했다.
- `npm.cmd test -- --runInBand --silent` 전체 41개 스위트 중 35개 통과, 테스트 253개 통과·14개 실패. `productDetail.test.tsx`, `BoardDetail.test.tsx`, `uploadImage.test.tsx`, `Boards.test.tsx`, `timeForToday.test.ts`, `src/app/api/test.ts`를 기준 커밋에서 별도 실행해 동일한 실패를 재현했다. 마지막 파일은 테스트가 없다.
- 다음은 A5다. 로그아웃 서버 간 HTTP 전환, 기존 access의 즉시 폐기 여부와 비밀번호 변경 후 현재 기기 유지 여부를 다룬다. 실계정·운영 DB·별도 Express와 배포 환경의 쿠키 전송은 로컬 대체 환경에서 검증할 수 없어 남겨 두었다. 복수 인스턴스는 A7에서, 전체 빌드는 통합 QA에서 확인한다.
