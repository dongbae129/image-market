# Image Market 인증 작업 인수인계

새 세션에서는 **A1 일반 로그인**부터 시작한다. 인증 전용 BFF를 유지하면서 브라우저 쿠키 관리와 백엔드의 계정 검증·토큰 발급 책임을 정리한다. 지금은 Next.js에서 기능과 배포 준비를 마치고, 백엔드 이관과 외부 세션 저장소 연결은 별도 작업으로 진행한다.

## 새 세션에서 시작하기

1. 저장소 루트의 [AGENTS.md](../AGENTS.md)와 이 문서의 공통 결정, 배정받은 작업, 검증 항목을 읽는다. Next.js 코드를 작성하기 전에 설치된 `node_modules/next/dist/docs/app/`에서 관련 가이드를 읽는다. 인증은 `guides/authentication.md`, 쿠키는 `api-reference/functions/cookies.md`, Proxy는 `api-reference/file-conventions/proxy.md`를 참고한다.
2. `git status --short --branch`, `git log -1 --oneline`, `git diff`, `git diff --cached`로 기준을 확인한다. **작성 시점은 `feat/author_token`, HEAD `bd15394`에 미커밋 변경이 있는 상태**다. 새 워크트리는 해당 커밋만으로 아래 변경과 이 문서를 가져오지 못한다. 현재 작업 폴더를 이어 쓰거나 변경이 포함된 기준 커밋에서 시작한다. 다른 세션의 변경을 되돌리지 않는다.
3. 아래 표에서 담당 ID와 선행 작업을 확인한다. 경로는 별도 표시가 없으면 저장소 루트 기준이다. 공유 파일은 담당 작업이 먼저 반영된 뒤 다음 담당자가 변경한다. 테스트는 담당 기능에 맞춰 실행하고 마지막에 결과를 남긴다.

### 새 에이전트에 전달할 문장

> `docs/AUTH_HANDOFF.md`와 `AGENTS.md`를 읽고 **A1**을 진행해. 현재 작업 트리와 선행 작업을 확인하고 담당 범위의 코드 수정과 검증까지 완료해. 확정된 설계와 미결 정책을 구분하고, 변경한 API 계약·테스트 결과·남은 문제를 다음 담당자가 이해할 수 있게 요약해.

다른 기능을 맡길 때는 **A1**을 표의 ID로 바꾼다. A7과 A8은 운영 환경과 이관 일정이 준비된 시점에 배정한다.

## 확정된 설계와 범위

| 영역 | 적용 원칙 |
|---|---|
| 인증 BFF | **인증 API에만 적용한다.** 브라우저가 호출하는 `/api/auth/*`는 Next.js에 둔다. BFF는 브라우저 쿠키를 읽고 설정·삭제하며 백엔드의 인증 결과를 화면에 필요한 응답으로 변환한다. |
| 일반 서비스 API | 상품·게시글·댓글·프로필·업로드·검색·다운로드·신고는 서비스 API를 직접 호출한다. 로그인 필요 여부와 BFF 경유 여부는 별개다. 권한·소유권은 백엔드에서 검증한다. |
| 백엔드 | 현재 Next.js Route Handler가 백엔드 역할도 한다. 이후 Express 또는 NestJS로 이관한다. 계정 검증, 토큰 발급·회전·폐기, 계정 상태 및 권한 검사는 백엔드 책임이다. |
| 브라우저와 SSR | 인증이 필요한 CSR 서비스 요청은 `privateApi`와 쿠키를 사용한다. 일반 로그인·재발급은 자체 재시도 루프가 생기지 않도록 별도 요청으로 보낸다. SSR 내부 HTTP 요청은 서버에서 읽은 액세스 토큰을 신뢰하는 서비스 API에만 명시적으로 전달한다. |
| 세션 저장소 | 현재 `Map`은 동시 재발급과 `familyId`·`jti` 검증용이다. 운영 저장소 후보는 Redis 또는 AWS ElastiCache다. PostgreSQL 세션 테이블 재도입이나 주기적인 정리 Cron은 이번 범위에서 제외한다. |
| 프론트 상태 | HttpOnly 쿠키와 React Query를 사용한다. Redux 토큰 저장·전역 Authorization 설정을 재도입하지 않는다. |
| 이번 범위 밖 | 실제 결제 연동, 성능 측정·최적화, 전체 API의 BFF 전환, 모든 페이지로 Proxy 확대, 실제 배포 및 인프라 생성. |

### 요청 흐름

```text
일반 로그인   브라우저 → Next BFF /api/auth/login → 백엔드 /api/authlogin
인증 필요 작업 브라우저 → privateApi → 서비스 API → 세션·소유권 확인
401 복구     privateApi → Next BFF /api/auth/restore → 세션 회전 → 쿠키 갱신 → 원 요청 1회 재실행
로그아웃      브라우저 → Next BFF /api/auth/logout → 세션 폐기 → 쿠키·개인 캐시 정리
```

위 흐름은 목표 계약이다. 현재 재발급·로그아웃은 발급자에 따라 로컬 함수 또는 외부 HTTP 호출을 사용한다. Proxy와 OAuth의 실제 진입점도 아래에 별도로 기록했다. URL에 `auth`가 들어간다는 이유만으로 모든 경로를 같은 계층으로 처리하지 않는다.

## 현재 코드에서 이어받을 내용

- **일반 인증** — [로그인 BFF](../src/app/api/auth/login/route.ts)와 [로그인 백엔드](../src/app/api/authlogin/route.ts)가 모두 사용자 조회와 bcrypt 검증을 한다. 기존 로컬 설정에서는 `EXPRESS_BACKEND_URL`과 `NEXT_PUBLIC_API_URL`이 같은 출처였다. 운영 주소와 실제 Express 서버 구성은 미확인이다.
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
| A8 | Express 또는 NestJS 이관 | 별도 이관 일정에 진행 | BFF와 서비스 API의 외부 계약 보존 |
| QA | 통합 회귀 및 운영 준비 판정 | A1~A6 통합 후, A7·A8 반영 때 재실행 | 증거가 있는 통과 항목과 미확인 항목 구분 |

A1이 로그인 응답과 발급자 계약을 정하고 A2가 공통 쿠키 함수를 정리한다. A3은 토큰 처리와 저장소에 집중한다. A4는 A2가 수정한 Proxy와 인터셉터를 이어받는다. A6은 공통 함수의 호출부를 담당한다. 병행할 때 공통 함수의 추가 변경은 담당자와 먼저 맞춘다.

## 작업별 지시서

### A1. 일반 로그인 BFF와 백엔드 분리

**담당 파일** — [로그인 화면](../src/app/signin/page.tsx), [BFF](../src/app/api/auth/login/route.ts), [백엔드](../src/app/api/authlogin/route.ts), [발급자 처리](../src/app/api/_lib/expressSession.ts), [탈퇴 결정 쿠키](../src/app/api/_lib/deletionDecisionCookie.ts).

1. 백엔드가 사용자 조회, 비밀번호 검증, 계정 상태 판단, 세션 발급을 한 번 수행하도록 만든다. BFF는 입력 형태를 검사하고 백엔드에 전달한 뒤 쿠키 설정과 응답 변환을 맡는다. 동일 Next 프로세스에서 공통 서버 함수를 호출하는 방법과 HTTP 계약을 유지하는 방법 중 선택 근거를 남긴다.
2. 현재 `bindExpressTokens`는 JWT를 재서명하고 refresh 발급자를 `express`로 바꾼다. 자체 발급과 외부 발급을 구분하고 기존 세션의 버전·만료·발급자 호환을 검증한다. A3에 발급자별 응답 형태를 전달한다.
3. **탈퇴 대기 계정을 주의한다.** 현재 두 로그인 경로 모두 423 처리와 결정 쿠키 발급 로직이 있다. 서버 간 요청의 쿠키는 브라우저에 자동 전달되지 않는다. BFF가 허용된 정보로 결정 쿠키를 설정하고 취소·최종 탈퇴 화면에 필요한 필드를 보존한다.
4. [기존 /api/login](../src/app/api/login/route.ts)과 토큰 원문을 반환하는 백엔드 경로의 사용처·외부 노출을 확인한다. 경로별 유지·제한·폐기 계획을 남긴다. 호출자가 있는 경로는 전환 순서를 먼저 정한다.

**검증** — 정상 로그인은 쿠키 2개와 `{ success: true }`를 반환한다. 비밀번호 불일치, 탈퇴 대기, 탈퇴 완료, 백엔드 장애를 구분한다. 토큰 원문과 비밀번호가 브라우저 JSON·로그에 남지 않는지 확인한다. `authLogin.test.ts`의 기존 BFF 직접 DB 조회 모의 처리는 새 책임에 맞춰 갱신한다.

### A2. 쿠키 정책과 요청 주소

**담당 파일** — [쿠키 함수](../src/app/api/_lib/authCookies.ts), [Proxy](../src/proxy.ts), [인터셉터](../src/libs/client/axiosIntercepotr.ts), `src/app/api/auth/{login,restore,logout}/route.ts`.

- 일반 로그인은 백엔드의 `acEx/reEx`, 공통 함수는 15분·14일, Proxy는 만료 기간을 생략한다. 쿠키 생성과 삭제에 공통 옵션을 적용한다. HttpOnly, 운영 Secure, SameSite, 경로, 만료를 확인하고 발급된 JWT보다 쿠키가 길게 유지되지 않도록 한다. 탈퇴 결정용 쿠키는 별도 목적과 수명을 유지한다.
- 현재 인터셉터의 `/api/auth/restore`는 `privateApi.defaults.baseURL`을 따라간다. 서비스 API 주소를 바꿔도 재발급은 Next BFF에 도착하도록 구분한다. 인증 요청 자체가 다시 인증 인터셉터에 들어가지 않게 한다.
- 브라우저 접근 주소와 내부 백엔드 주소의 관계를 기록한다. **권장안**은 같은 공개 호스트에서 경로별로 Next BFF와 서비스 백엔드를 라우팅하는 방식이다. 별도 호스트라면 쿠키 전송 범위, 자격증명 허용 출처, SSR 전달, 상태 변경 요청의 출처 검증을 함께 점검한다. `withCredentials` 설정만으로 호스트 전용 쿠키가 공유되지는 않는다.

**검증** — 로그인, CSR 갱신, Proxy 갱신, 로그아웃의 실제 응답 쿠키 속성을 비교한다. 프론트와 서비스의 주소를 다르게 둔 테스트에서도 로그인·재발급·로그아웃은 Next로, 일반 요청은 서비스로 향해야 한다.

### A3. Map 기반 세션 회전과 외부 저장소 준비

**담당 파일** — [토큰 서비스](../src/app/api/_lib/tokenService.ts), [발급자 분기](../src/app/api/_lib/expressSession.ts), [세션 버전](../src/libs/server/sessionVersion.ts).

- 현재 Map은 `familyId → jti`만 보관한다. 회전 시 기존 항목을 지운 뒤 새 `familyId`와 `jti`를 생성한다. 재발급 요청이 같은 세션 계보에 속하는지 추적할 기준과 만료·폐기 동작을 문서화한다.
- **제안**은 기기별 로그인 세션 식별자를 유지하고 회전마다 `jti`를 교체하는 방식이다. 비교와 교체는 한 번의 원자적 작업으로 처리한다. 중복 요청의 결과와 재사용 시 폐기 범위는 A4가 구별할 수 있어야 한다. 오래된 요청이 최신 상태를 덮어쓰는 상황을 테스트한다.
- 생성·상태 확인·회전·폐기를 저장소 경계 안에 둔다. `expressSession.ts`에서 직접 `sessionDB.has`를 호출하는 의존성도 확인한다. Map으로 먼저 검증하고 A7에서 같은 테스트를 외부 저장소에 적용할 수 있게 한다.

**검증** — 첫 발급, 정상 회전, 동일 토큰 동시 요청, 이전 토큰 재사용, 만료, 폐기 후 재발급 거절, 다른 기기 세션 독립성을 확인한다. 만료와 저장소 오류를 구분한다.

### A4. 재발급 경로와 실패 처리

**담당 파일** — [재발급 BFF](../src/app/api/auth/restore/route.ts), [백엔드 재발급](../src/app/api/user/restore/route.ts), [세션 상태](../src/app/api/auth/session-state/route.ts), [Proxy](../src/proxy.ts), [인터셉터](../src/libs/client/axiosIntercepotr.ts).

- CSR은 `POST /api/auth/restore`, Proxy는 `POST /api/user/restore`를 호출한다. 이전 `GET /api/user/restore`도 남아 있다. 경로별 입력·출력 차이를 보존하며 A3의 회전 규칙을 공유한다. 기존 GET의 사용처와 폐기 가능 여부를 확인한다.
- Proxy는 현재 액세스 쿠키가 **없을 때**만 갱신한다. 쿠키는 남았지만 JWT가 만료된 경우를 별도로 검증한다. `session-state`가 서명과 계정 버전만으로 이미 폐기된 refresh 세션을 활성으로 판단하지 않도록 A3의 세션 상태와 맞춘다.
- 아래 표는 **권장 오류 처리**다. 같은 탭에서 재발급을 공유하는 동작과 원 요청 1회 재시도를 유지한다. 여러 탭과 Proxy가 겹칠 때 늦은 응답이 최신 쿠키를 지우지 않게 한다.

| 상황 | 처리 및 검증 |
|---|---|
| 보호 API의 401 | 재발급 성공 후 원 요청 1회 재실행. 권한 거부 403과 비공개 404는 재발급 대상에서 제외 |
| 만료·폐기가 확인된 refresh | 해당 세션 종료. 백그라운드 요청의 `redirectOnAuthFailure: false` 존중 |
| 탈퇴 대기·비활성 | 계정 정책에 맞게 인증 종료. 탈퇴 의사 확인 흐름 보존 |
| 저장소·인증 서버 장애 | 5xx 또는 네트워크 오류로 전달. 유효 쿠키 유지, 일괄 로그인 이동 방지 |
| 동시 회전 충돌 | 최신 세션 보존. 무한 재시도, 중복 쓰기, 늦은 쿠키 삭제 방지 |

**검증** — 두 탭 동시 갱신, Proxy와 CSR 경합, 401 재시도 후 재차 401, 갱신 중 로그아웃, 일시 장애 후 복구를 확인한다. 현재 `axiosIntercepotr.test.ts`의 동시 요청은 한 실행 환경만 다룬다.

### A5. 로그아웃과 계정 변경

**담당 파일** — [로그아웃 BFF](../src/app/api/auth/logout/route.ts), [백엔드 로그아웃](../src/app/api/authlogout/route.ts), [브라우저 캐시](../src/libs/client/logout.ts), [비밀번호 변경](../src/app/api/user/password/route.ts), [재설정](../src/app/api/find/reset-password/route.ts), [탈퇴](../src/app/api/user/deletion/route.ts), [탈퇴 취소](../src/app/api/user/deletion/cancel/route.ts).

- 현재 일반 로그아웃은 쿠키 삭제·refresh 폐기를 시도하며 백엔드 폐기 실패도 성공으로 응답할 수 있다. 로컬 로그아웃과 서버 폐기 결과를 구분한다. 이미 발급된 자체 access JWT는 만료까지 최대 15분 유효할 수 있다.
- 비밀번호 재설정은 `sessionVersion`을 증가시키고, 설정 화면의 비밀번호 변경은 기존 버전을 확인한 뒤 비밀번호만 바꾼다. 탈퇴 취소 시 과거 세션의 재활성 여부도 확인한다.
- **미결 정책**은 일반 로그아웃 직후 access까지 즉시 무효화할지, 비밀번호 변경 후 현재 기기를 유지할지다. 선택지와 영향을 먼저 제시한다. 사용자 단위 버전 증가는 모든 기기에 영향을 준다. 기기별 즉시 폐기는 access에 세션 식별자와 보호 API의 폐기 확인이 필요하다.

**검증** — 두 기기, 재로그인, 비밀번호 변경·재설정, 탈퇴 신청·취소, 연속 로그아웃을 조합한다. 로그아웃 후 다른 계정이 이전 계정의 이메일·업로드·비공개 상품 캐시를 볼 수 없어야 한다.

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

### 작업 완료 보고 형식

```text
작업 ID / 상태 / 기준 커밋 또는 작업 트리
변경한 파일과 기능
브라우저 ↔ BFF ↔ 백엔드 계약에 생긴 변화
실행한 명령과 결과 / 실제 환경에서 확인한 내용
미확인 항목과 미결 정책
다음 담당 ID / 함께 반영해야 하는 파일 또는 선행 변경
```
