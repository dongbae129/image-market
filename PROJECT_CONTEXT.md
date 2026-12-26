# Image Market 프로젝트 컨텍스트

초기 분석 **2026-12-01** (`fdd4a9a`) · 프로필 및 이미지 실패 복구 갱신 **2026-12-06** · 댓글 관리 및 신고 갱신 **2026-12-07** (`feat/comment`, 기준 커밋 `c4a08b0`와 작업 트리) · SSR 및 새로고침 검증 갱신 **2026-12-17**

이미지 피드, 커뮤니티 게시판, 사용자 프로필, Pro 이미지 구매와 다운로드를 제공하는 Next.js 앱이다. 이미지 바이너리 전송은 브라우저와 S3 사이에서 이루어지고, 변환과 객체 정리는 SQS에 연결된 Lambda가 처리한다. 이 문서는 로컬 코드와 배포 기록을 기준으로 작성했다. 운영 AWS·Supabase·Express 설정, 트래픽, 비용, 데이터 분포는 확인하지 않았다. 부하 예시의 가정과 운영에서 계측할 값은 7절에 명시했다.

## 1. 아키텍처와 기술 스택

| 영역 | 현재 구현 |
| --- | --- |
| 웹 | Next.js **16.5.1**(16.x Active LTS), React **18.3.1**, TypeScript **5.6.2**. Next.js는 Node.js **20.9 이상**을 요구한다. `src/app`의 **App Router**를 사용한다. `page.tsx`와 `layout.tsx`가 페이지를 구성하고, `src/app/api/**/route.ts`가 백엔드 HTTP API를 구현한다. `@modal/(.)product/[id]`는 병렬·가로채기 라우트로 피드에서 상품 상세를 모달로 연다. 같은 URL로 바로 진입하면 독립 상품 상세 페이지가 열린다. [Next.js 16 업그레이드 가이드](https://nextjs.org/docs/app/guides/upgrading/version-16) |
| 프런트엔드 | 서버 컴포넌트가 주요 화면의 초기 데이터를 미리 가져오고 TanStack Query v5로 하이드레이션한다. 홈·프로필은 TanStack Virtual의 스크롤 위치를 이용한 커스텀 masonry 가상화를 쓴다. Tailwind, CSS/SCSS, React Hook Form, React Quill을 사용한다. |
| DB | **Supabase PostgreSQL**. Next.js는 **Prisma 5.20.0**으로 접근하고, main/DLQ Lambda는 **supabase-js v2**를 사용해 Data API와 RPC로 같은 DB를 갱신한다. 스키마와 마이그레이션은 `prisma/`에 있다. |
| 이미지 | **S3**에 임시 파일, 원본, 파생 이미지를 저장한다. **CloudFront**가 미리보기와 아바타를 제공하며 `next/image`는 커스텀 로더를 사용한다. **Sharp**로 디코딩·리사이즈·인코딩한다. 웹 잠금 파일과 운영 main Lambda 배포 ZIP은 Sharp **0.35.6**을 사용한다. |
| 비동기 작업 | Next.js Route Handler와 서버 유틸이 **SQS**로 메시지를 보낸다. 소스 큐가 main Lambda를, redrive 대상 DLQ가 DLQ Lambda를 호출하도록 설계돼 있다. 이미지 업로드 요청에서는 **S3 업로드 성공 후 Next.js의 완료 API가 SQS에 발행**한다. |
| 인증과 외부 서비스 | JWT·쿠키 기반 앱 인증, bcrypt 로컬 비밀번호, Kakao OAuth 및 계정 연결, 일부 로그인·재발급·로그아웃의 Express 위임, SMTP 이메일, PortOne/Iamport 결제 확인을 사용한다. |

```mermaid
flowchart LR
    Browser["브라우저"] -->|페이지·API| Next["Next.js"]
    Browser -->|서명된 POST| S3["S3"]
    Next -->|Prisma| DB["Supabase PostgreSQL"]
    Next -->|변환·삭제 작업| Queue["SQS 소스 큐"]
    Queue --> Worker["main Lambda"]
    Queue -->|재시도 소진| DLQ["SQS DLQ"]
    DLQ --> Fallback["DLQ Lambda"]
    Worker --> S3
    Fallback --> S3
    Worker --> DB
    Fallback --> DB
    S3 --> CDN["CloudFront"]
    CDN -->|미리보기·아바타| Browser
```

[패키지 정의](package.json) · [루트 레이아웃](src/app/layout.tsx) · [Next 설정](next.config.js) · [Prisma 스키마](prisma/schema.prisma)

`server.js`는 `npm run stest`에서 사용하는 로컬 HTTPS 실행 경로다. `src/app`의 단독 `.tsx`·`.ts` 파일, `r2client.ts`, Firebase·3D 예제, MSW, 구형 Pages 스타일 핸들러가 혼재한다. 엔드포인트 변경 시 등록된 `route.ts`와 화면에서 실제로 호출하는 코드부터 추적한다. 예외적으로 구형 R2 업로드도 `/api/product/upload`에 등록되어 있으므로 보안·운영 범위에는 포함된다.

## 2. 핵심 데이터 흐름

### 일반 이미지의 등록·수정·삭제

1. **티켓 발급.** `POST /api/product/init`은 인증 후 JPEG·PNG·WebP·AVIF 1~3장에 대해 파일별로 `temp/<uuid>.<ext>`에 60초간 유효한 S3 presigned POST를 발급한다. 파일 크기는 1바이트~10 MiB이고 서명에 확장자별 MIME을 포함한다. 실제 디코딩은 Lambda가 맡는다. `ImageUploadTicket`은 발급 사용자와 임시 키를 10분간 연결한다.
2. **브라우저 → S3 → 메타데이터 등록.** 상품은 대표 이미지 1장, 게시글은 유지·추가 합계 최대 3장이다. 이미지 없는 글은 티켓과 SQS를 건너뛴다. 게시물, 태그, 이미지, 필요한 조회수·Pro 버전 저장과 티켓 삭제는 한 트랜잭션에서 처리한다. 소유자·만료·미사용 조건이 맞지 않으면 409로 되돌린다. 커밋 후 기존 메시지를 한 번 발행한다.
3. **main Lambda → S3·DB.** DB에서 객체 키와 현재 상태를 확인한 뒤 임시 객체를 읽는다. Sharp로 회전 정보를 반영해 폭 **474px**·**736px** 파생본을 만들며 작은 이미지는 확대하지 않는다. JPEG는 `.jpg`로 정규화하고 원본 바이트는 `original/<key>`로 복사한다. `dominantColor`는 RGB 채널 평균이고, LQIP는 **10×10px 이내** WebP data URL이다. Product는 정규화 키·색상·LQIP를, BoardImage는 키·색상을 저장하며 상태를 `READY`로 전환한다. Pro 활성 버전의 이미지 키도 동기화하고 임시 객체를 정리한다.
4. **실패 처리.** 웹에서 SQS 전송이 실패하면 [보상 처리](src/libs/server/imageUploads.ts)가 동일한 키의 `PROCESSING` 행만 변경한다. 신규 상품과 새 게시글 첨부는 `FAILED`로 표시하고 `imageFailed` 응답으로 같은 글의 수정 화면을 연다. 정상 상품 교체 중 전송 실패는 이전 이미지·상품 정보·태그·활성 Pro 버전을 복원하고 503을 반환한다. 전송 후 변환 실패는 기존 SQS 재시도와 DLQ 정책을 따른다. 등록 전 오류 또는 503이 발생하면 입력창을 유지한다. 브라우저가 허용하면 로그인한 계정과 글별로 같은 탭의 sessionStorage에 이미지 제외 작성 내용을 저장해 복원할 수 있다. 작성자는 프로필에서 실패했거나 처리 중인 상품의 이미지를 직접 교체할 수 있다. 업로드 Cron과 시간 기준 강제 실패 전환은 없다.
   [정리 작업](src/app/api/cron/storage-cleanups/route.ts)은 파일 삭제 메시지도 전송 대기 중인 `PENDING` 건만 발행한다. 발행 오류는 `PENDING`으로 유지하며 `QUEUED`와 DLQ의 `FAILED`는 재발행하지 않는다. 배포 전부터 `FAILED`였던 삭제 작업은 발행 오류와 DLQ 실패가 섞일 수 있어 별도 확인이 필요하다.
5. **삭제와 판매 철회.** Board 수정으로 제거한 파일은 `StorageCleanupJob`에 기록하고 `DELETE_ASSETS`로 처리한다. Board 전체 삭제는 `DELETE_PENDING`으로 바뀌면서 공개 조회에서 숨겨지고, `DELETE_BOARD`가 S3 정리 후 DB를 물리 삭제한다. DB 관계의 cascade로 이미지 레코드·댓글·태그·조회수 레코드가 삭제된다. DLQ에서도 Board 삭제를 한 번 더 시도하며 실패 시 `DELETE_FAILED`를 기록한다. Product 삭제는 `saleStatus=WITHDRAWN`으로 처리해 기존 구매자의 버전별 다운로드를 유지할 수 있다.

근거 [업로드 UI](src/app/upload/_component/MetaDataEditor.tsx) · [티켓 API](src/app/api/product/init/route.ts) · [상품 API](src/app/api/product/route.ts) · [게시판 API](src/app/api/board/route.ts) · [main Lambda](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs) · [DLQ Lambda](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-dlq-updated.mjs)

### 작성자의 이미지 실패 복구

| 화면 | 상태와 복구 동선 |
| --- | --- |
| 상품 상세 | 대표 이미지 한 장이 필수다. 일반 상세에서 `PROCESSING`은 기존 로딩 화면을, `FAILED`는 실패 안내를 보여준다. 실패한 상품의 작성자는 **이미지 다시 올리기**로 기존 상품 수정 화면에 이동해 새 대표 이미지를 저장한다. 홈 피드에는 `READY + ACTIVE` 상품만 들어가므로 홈에서 여는 상품 모달은 이 복구 동선에 포함하지 않는다. |
| 게시글 상세 | 본문·댓글과 정상 첨부는 계속 표시된다. `PROCESSING` 첨부는 스켈레톤, `FAILED` 첨부는 실패 표시가 나온다. 작성자는 **이미지 교체**로 기존 게시글을 수정한다. 실패한 첨부는 수정 화면의 유지 목록에서 제외하며 저장 시 제거한다. |
| 게시판 목록·프로필 게시판 탭 | 첫 첨부의 상태를 공용 카드에서 렌더링한다. `PROCESSING`은 썸네일 자리에 로딩, `FAILED`는 실패 표시, `READY`는 실제 썸네일이다. 첨부가 없으면 썸네일 영역을 만들지 않는다. 현재 페이지에 처리 중인 대표 이미지가 있으면 **5초** 간격으로 목록을 다시 읽고, 대표 이미지 처리가 끝나면 폴링을 중단한다. |

`READY` 이미지의 브라우저 로딩 오류는 변환 실패와 구분된다. **다시 불러오기**는 해당 이미지 주소에 재요청 매개변수를 붙여 브라우저에서만 다시 요청한다. 실패한 파일을 교체할 때에는 기존 수정 API와 새 S3 업로드 티켓을 사용한다.

근거 [상품 상세](<src/app/product/[id]/_component/ProductPage.tsx>) · [게시글 상세](<src/app/board/[id]/_component/BoardDetailPage.tsx>) · [게시판 목록](src/app/board/_component/BoardPostList.tsx) · [게시판 대표 이미지](src/app/board/_component/BoardCoverImage.tsx)

### 프로필 사진

- `POST /api/user/avatar`가 로그인·Origin·파일 형식을 확인하고 `UserAvatarJob`과 revision을 발급한다. 티켓은 **60초**, **1 MiB**, 지정 MIME 일치 조건이고 임시 경로는 `temp/profile-<jobId>.<ext>`다. 브라우저가 직접 업로드하고 `POST /api/user/avatar/[jobId]`가 작업 소유자와 S3 객체 크기를 확인한 뒤 큐에 넣는다.
- main Lambda는 작업 ID로 경로를 읽는다. **2,500만 입력 픽셀 제한**, 멀티프레임 거부, 회전 보정과 중앙 크롭을 거쳐 `profile/256x/<jobId>.webp`에 **256×256**, WebP 품질 **82**로 기록한다. 조건부 S3 쓰기와 DB의 `finish_user_avatar_job` RPC가 중복 처리와 이전 revision 반영을 제어한다. 업데이트가 커밋될 때까지 기존 아바타가 표시된다. 교체·초기화·탈퇴에서 기존 객체를 정리하며, S3에서 삭제해도 CDN에는 TTL 동안 남을 수 있다.
- 설정 화면은 작업 상태를 **2초** 간격으로 조회한다. 저장 직후 확인 루프의 제한은 **5분**이며, 재진입 경로에서는 오래된 `QUEUED` 작업의 재전송 가능 여부를 제공한다. 11월 30일 배포 문서에 이관할 마이그레이션, Lambda 소스, CDN 경로, 임시 객체 수명 주기가 기록되어 있다. 해당 문서는 11월 17일 폴더의 두 `.mjs` 파일을 가리킨다.

근거 [아바타 API](src/app/api/user/avatar/route.ts) · [아바타 마이그레이션](prisma/migrations/20261130120000_profile_image_management/migration.sql) · [프로필 사진 배포 문서](.superpowers/sdd/2026-11-30-profile-image-management/deploy.md)

### 피드·프로필·검색·Board 조회

| 화면 | 조회와 페이지네이션 |
| --- | --- |
| 홈 `/` | SSR이 `getProducts`와 현재 사용자 정보를 미리 읽는다. `GET /api/product?id=0`이 `READY + ACTIVE` 상품을 **6개**씩 반환한다. 화면 하단 sentinel을 IntersectionObserver로 감지해 직전 응답의 마지막 ID를 커서로 보낸다. 6개 미만이면 종료한다. SSR은 첫 페이지를 렌더링하고 이후 masonry가 뷰포트 위아래 **800px** 여유를 포함해 화면에 필요한 카드만 렌더링한다. |
| 공개 프로필 `/profile/[name]` | 동적 세그먼트 이름은 `name`이며 실제 값은 사용자 ID다. SSR은 방문자의 로그인 상태와 선택된 탭의 초기 목록을 준비한다. 상품 탭은 **6개**씩 읽고 커스텀 가상화를 적용한다. 본인 프로필에서만 실패 상품이 추가로 표시된다. 게시판 탭은 작성자 필터와 기존 게시글 카드·페이지네이션을 사용한다. 본인 상품·게시글 카드의 톱니바퀴는 기존 수정 화면을 연다. |
| 이미지 검색 `/product?search=...` | 공통 헤더에서 Feen을 선택해 검색한다. 서버가 제목·해시태그 검색의 첫 페이지를 조회해 목록의 초기 데이터로 넘긴다. 후속 페이지는 전용 검색 API에서 한 번에 **6개**와 다음 커서를 받는다. 결과는 홈과 같은 가상화·CDN 이미지 경로를 사용하고 상품 상세로 이동한다. |
| 게시판 `/board?page=1` | 검색어 없이 열면 기존 목록 API에서 카테고리를 적용해 최신순으로 조회한다. 검색어가 있으면 전용 검색 API에서 관련도순으로 조회한다. SSR과 화면은 같은 검색 조건으로 **7개**와 총 건수·페이지 정보를 읽는다. 사이드바 인기글·키워드와 홈 트렌딩에는 고정 데이터가 있다. |
| 상품 상세 `/product/[id]` | SSR이 상품 정보, 로그인 사용자, 첫 댓글 미리보기 **최대 1개**를 준비한다. 브라우저의 상세 POST로 조회수를 기록한다. 후속 댓글은 커서로 읽는다. 모달의 **상세 보기**는 새 문서로 이동하며 전체 상세가 자체 SSR 조회를 수행한다. |
| 게시글 상세 `/board/[id]` | SSR이 본문, 로그인 사용자, 첫 댓글 **최대 3개**를 병렬로 조회한다. 본문 GET은 조회수를 증가시키고 표시 가능한 댓글 개수를 반환한다. 댓글 본문과 다음 커서는 별도 댓글 API에서 받는다. 상품·게시글 상세는 이미지 처리 중 **2초**마다 상세를 다시 읽는다. |
| 프로필 설정 `/profile/settings` | SSR이 `GET /api/user`를 호출해 설정 폼의 사용자 정보를 준비한다. 헤더는 같은 응답에서 아바타와 프로필 링크를 렌더링하며, 설정 폼은 `['userInfo']`로 하이드레이션한다. |

홈·프로필은 주로 `474x/<key>`, 상세·모달은 `736x/<key>`를 사용한다. 홈·프로필 카드의 색상 배경에는 `dominantColor`가 사용된다. Product API는 LQIP도 반환하지만 해당 카드들의 Next Image blur 처리는 주석 상태다. 커스텀 로더는 CloudFront URL에 `w`, `q`를 붙인다. 이 값이 실제 변환과 캐시 키에 반영되는지는 CDN 설정에 달려 있다.

근거 [홈 SSR](src/app/page.tsx) · [masonry](src/app/_components/MasonryFeed.tsx) · [상품 검색](src/app/product/page.tsx) · [공통 헤더 검색](src/app/_components/SearchInput.tsx) · [Board 목록](src/app/board/_component/BoardPostList.tsx) · [이미지 로더](<src/app/product/[id]/_lib/llTest.js>)

#### 공통 헤더와 프로필 진입

- 홈은 페이지에서 헤더를 렌더링하고, 다른 경로는 루트 레이아웃의 `@header` 슬롯을 사용한다. 로그인 방문자는 본인의 아바타와 프로필 링크를, 비로그인 방문자는 로그인 링크를 첫 HTML에서 받는다. 홈·상품 상세·게시글 상세·프로필 설정은 헤더와 본문에 현재 사용자 응답을 공유한다. 공개 프로필의 헤더와 본문은 같은 프로필 사용자 결과를 공유한다. 본인 프로필의 헤더는 그 응답에서 아바타를 가져오고, 로그인 상태로 타인의 프로필을 열면 방문자 아바타는 `/api/user/header`에서 읽는다.
- 공통 헤더에서는 **구매 내역**과 **신고 관리** 링크를 제거했다. 로그인 사용자의 **댓글 신고 내역** 진입점은 알림 아이콘에 있다. 구매 내역의 기존 경로는 `/purchases`이며, 내 프로필 상단에 둘 버튼과 별도 관리자 화면은 [구매 내역 진입점과 관리자 대시보드 설계](docs/superpowers/specs/2026-12-15-profile-and-admin-dashboard-design.md)에 정리했다.

#### SSR 중복 요청과 새로고침 검증

목록·본문·첫 댓글은 서버 결과를 브라우저 쿼리의 초기 데이터로 전달한다. 게시글 첫 댓글은 `['board-comments', id]`로 하이드레이션해 마운트 직후의 첫 페이지 재요청을 막는다. 프로필 설정의 헤더와 본문이 수행하는 동일한 서버 GET은 문서 요청 안에서 한 번 실행되며, 브라우저 설정 폼은 `['userInfo']`에 받은 데이터를 사용한다. 개인화 응답은 `private, no-store` 정책을 따른다. [헤더 라우트](<src/app/@header/[...segments]/page.tsx>) · [게시글 상세 SSR](<src/app/board/[id]/page.tsx>) · [프로필 설정 SSR](src/app/profile/settings/page.tsx)

| 검증 대상 | 로컬 프로덕션 빌드에서 확인한 결과 |
| --- | --- |
| 홈·공개 프로필 두 탭·게시판 목록·상품 검색 | 실제 DB로 상품 검색, 게시판 목록과 프로필 두 탭의 첫 목록이 HTML에 들어가는 것을 확인했다. 테스트 데이터를 사용한 Edge 새로고침에서 홈·프로필 두 탭·게시판 목록의 첫 페이지 GET은 브라우저에서 각각 **0회**였다. |
| 상품 상세 | 테스트 데이터로 상품과 첫 댓글이 첫 HTML에 들어갔다. Edge의 초기 요청에서 상세 GET과 첫 댓글 GET은 각각 **0회**, 조회수 POST는 **1회**였다. |
| 게시글 상세 | 실제 공개 게시글을 Edge에서 새로고침한 뒤 스크립트를 제외한 문서 HTML에서 첫 댓글 본문을 확인했다. 브라우저에서 첫 댓글 GET은 **0회**였다. 테스트 데이터에서 서버의 본문 GET과 첫 댓글 GET은 각각 **1회**였다. |
| 프로필 설정 | 로그인 테스트 계정으로 Edge에서 새로고침해 설정 폼과 로그인 아바타가 첫 HTML에 들어가는 것을 확인했다. 서버의 `/api/user`는 **1회**, `/api/user/header`와 브라우저의 추가 사용자 GET은 각각 **0회**였다. |

2026-12-17 프로덕션 빌드와 댓글·헤더·프로필·상품 상세 관련 Jest 테스트 **44개**가 통과했다. 별도의 데스크톱 Edge 비교에서는 실제 CDN 이미지로 홈과 프로필을 일반 새로고침 **7회씩** 측정했다. 첫 6개 이미지가 모두 표시 가능한 프레임의 중앙값은 홈 **155ms**, 프로필 **199ms**였다. 프로필의 첫 6개 이미지는 7회 모두 첫 카드 프레임부터 페이드 없이 표시됐다. 캐시 우회 새로고침에서는 카드보다 늦게 도착한 6개에 **300ms** 페이드가 적용됐다. 네트워크 지연은 추가하지 않았다.

#### 1번 검색·필터

2026-12-10 `feat/search` 구현 기준.

| 헤더 선택 | 화면과 API | 검색 대상과 이동 방식 |
| --- | --- | --- |
| Feen | `/product?search=…` → `GET /api/search/products` | **상품 제목과 해시태그만** 검색한다. 상품 설명은 검색 조건과 순위에서 제외한다. 홈의 상품 카드와 이미지 경로를 재사용하고, 검색 결과에서 상품 상세로 이동한다. 검색 무한 스크롤은 서버가 반환한 커서를 사용한다. |
| 게시판 | `/board?search=…&category=…&page=…` → `GET /api/search/boards` | 제목·해시태그·본문을 검색하고 카테고리를 함께 적용한다. 검색어 없이 카테고리만 고르면 기존 게시판 목록 API를 사용한다. 검색어 또는 카테고리가 바뀌면 첫 페이지로 이동하고, 페이지를 이동할 때는 조건을 유지한다. |

- 두 API는 한글의 유니코드 조합 형태, 영문 대소문자, 연속 공백을 통일하는 규칙을 공유한다. 여러 검색어는 대상 필드에 나뉘어 있어도 모두 일치해야 한다. `#태그`는 쉼표로 저장된 태그를 개별 값으로 비교한다. `C++`의 `+`, `%`, `_` 같은 문자는 요청 전달과 부분 일치 쿼리에서 의도한 문자 그대로 처리한다.
- 순위는 제목 전체 일치 → 제목에 동일 순서로 검색문 포함 → 모든 단어가 제목에서 일치 → 제목·태그로 모든 단어 충족 순이다. 게시판은 본문이 필요한 일치를 그다음에 배치한다. 동점은 작성 시각과 ID의 내림차순으로 정렬한다. Feen 커서는 일치 단계·작성 시각·ID에 검색 조건을 결합한다.
- 일반 결과가 없을 때 제목·태그의 띄어쓰기 변형을 보완한다. 이 경우에도 명시적인 `#태그` 조건과 카테고리를 유지하고, 같은 검색 조건의 후속 페이지에서 일반 검색과 보완 검색을 섞지 않는다.
- 게시글 본문은 신·구 데이터 모두 DB에 저장된 평문 문자열로 검색한다. Quill 시기에 작성된 HTML의 평문 정리는 운영자가 별도로 수행한다.
- 공개 조건은 검색과 목록에서 동일하게 적용한다. Feen은 이미지 준비 완료·판매 활성·숨김 없음, 게시판은 삭제 상태 활성·숨김 없음인 항목을 대상으로 한다. 구현 시 목록과 총 건수의 조건 일치, 새로고침·뒤로가기에서의 필터 유지, 결과 없음과 조회 오류의 구분, 페이지 경계에서의 중복·누락을 확인한다. 검색 성능의 계측과 최적화는 [배포 후 검색 성능 검증](#배포-후-검색-성능-검증-추후-진행)에서 다룬다.

검증 상태. Supabase 읽기 전용 검증에서 검색 순위, Feen 설명 제외, 게시판 본문·카테고리, 정확한 태그 일치, 띄어쓰기 보완과 특수문자 처리를 확인했다. 2026-12-11 로컬 브라우저에서 Feen을 스크롤한 뒤 서버 커서로 다음 결과를 받아 새 카드가 표시되는 것을 확인했다. 게시판은 검색어와 카테고리를 유지하며 1페이지 7건·2페이지 4건을 표시했다. 2페이지에서 새로고침한 뒤 뒤로 가면 URL만 돌아가던 문제를 고쳤다. 현재 URL로 목록을 갱신하도록 변경한 뒤 새로고침과 뒤로가기, 카테고리 변경 후의 뒤로가기에서 필터·페이지·결과 복원을 확인했다.

2026-12-11 배포 검증. `npm run build`가 번들 컴파일, 타입 검사, 린트, 정적 페이지 생성 59/59를 통과했다. 배포 검사 범위는 실제 라우트와 해당 라우트가 참조하는 소스이며, 테스트 및 배포 경로에서 참조하지 않는 실험 파일은 이 검사 범위 밖에 있다. Jest는 Next.js 변환과 MSW Node 서버 설정을 사용한다. 검색·게시판·신고·프로필·이미지 관련 자동 테스트 83개가 통과했다.

Next.js 16.5.1 적용 후 Node.js 24.15.0에서 `npm run build`를 다시 실행해 린트, 타입 검사, 번들 컴파일, 정적 페이지 생성 57/57을 통과했다. Next.js 16에서 제거된 `next lint` 대신 `scripts/lint-production.cjs`로 배포 소스를 검사하고 webpack을 명시한다. 로컬 프로덕션 브라우저에서 상품 모달 열기·닫기, 게시판 검색어·카테고리·2페이지 복원, 잘못된 로그인 거부, 상품 이미지 미리보기를 확인했다. 관련 회귀 테스트 11개 스위트의 73개 테스트가 통과했다. 이후 실제 테스트 계정 로그인과 S3·SQS·운영 Lambda까지 이어지는 웹 업로드를 확인했다. [Lambda 운영 배포와 의존성 감사](#2026-12-12-lambda-운영-배포와-의존성-감사)

전체 Jest 재실행에서 통과한 스위트는 19개, 실패한 스위트는 9개다. 실패한 스위트 목록은 업데이트 전 Next.js 14.2.14 커밋과 동일했다.

### 댓글 관리와 신고

- 상품 상세·모달과 게시글 상세에서 댓글 작성자가 본인 댓글을 수정하거나 삭제한다. API는 활성 세션, 게시물 ID, 댓글 ID, 작성자 ID를 확인한다. 목록은 작성 시각과 ID를 함께 커서로 사용해 앞 페이지의 댓글이 삭제된 뒤에도 이어서 조회할 수 있다.
- 댓글 신고는 계정·댓글·버전당 한 번 접수한다. 본인 댓글은 신고할 수 없다. 유형은 욕설·모욕·괴롭힘, 혐오·차별, 위협·개인정보 노출, 스팸·사기, 기타이며 기타에는 사유가 필요하다. 댓글 수정 후에는 새 버전의 신고를 별도로 집계한다. 상품과 게시글 신고는 항목당 한 번 접수한다.
- 댓글은 고위험 문구가 확인된 신고 한 건 또는 같은 버전에 24시간 내 유효 신고 세 건으로 임시 블라인드한다. 가입 후 24시간이 지나지 않은 계정의 신고는 횟수 집계에서 제외한다. 계정별 댓글 신고 접수 한도는 시간당 열 건이다. `MODERATION_HIGH_RISK_COMMENT_TERMS`에 JSON 문자열 배열을 설정해 기본 고위험 문구에 규칙을 추가할 수 있다. 관리자가 공개 유지나 복구를 결정한 버전은 자동으로 다시 가리지 않는다.
- 댓글 상태는 `VISIBLE`, `AUTO_HIDDEN`, `ADMIN_HIDDEN`, `AUTHOR_DELETED`다. 작성자 삭제 시 공개 목록과 댓글 수에서 제외하되 DB 행과 본문은 보존한다. 신고 당시 댓글 본문, 처리 및 증거 열람 기록은 검토가 끝난 뒤에도 관리자 전용으로 보존한다. 협조 요청에 따른 자료 제공은 관리자 화면에서 요청 근거와 범위를 기록하며, 제공 자체는 운영 절차에서 처리한다. 보관·파기 기간은 별도 정책으로 정한다.
- 로그인한 사용자는 헤더의 **댓글 신고 내역**에서 본인의 신고 진행 상태와 받은 조치를 확인한다. 작성자는 확정 숨김에 한 번 이의제기할 수 있다. 관리자는 같은 댓글 버전의 신고를 함께 검토하고, 위반 시 경고 또는 1·7·30일 댓글 작성 제한을 적용할 수 있다.
- `/admin/reports`의 신고 관리 API는 활성 세션과 DB의 `ModerationAdmin` 권한을 확인한다. 기존 환경변수에서 전환하는 환경은 [관리자 테이블 생성](prisma/migrations/20261214120000_moderation_admins/migration.sql)과 [기본 키 변경](prisma/migrations/20261214130000_moderation_admin_primary_key/migration.sql)을 적용하고 Prisma Client를 생성한 뒤, 기존 설정이 있는 상태에서 `node scripts/migrate-moderation-admins.cjs`를 한 번 실행해 권한을 옮긴다. 숨김 처리한 콘텐츠는 공개 목록과 상세 조회에서 제외한다. 숨김 상품에는 새 구매와 무료 다운로드를 제공하지 않으며 기존 구매 권한은 유지한다.
- 배포 시 [신고 마이그레이션](prisma/migrations/20261207120000_moderation_reports/migration.sql)과 [댓글 신고 정책 마이그레이션](prisma/migrations/20261207130000_comment_moderation_policy/migration.sql)을 순서대로 적용하고 Prisma Client를 생성한다. 공개 앱에서 숨겨진 이미지의 기존 CDN 주소는 버킷과 CDN 접근 정책의 적용을 받는다.

근거 [관리자 화면](src/app/admin/reports/page.tsx) · [신고 버튼](src/app/_components/ReportButton.tsx)

#### 4번 검증 상태와 보완 사항

2026-12-09 점검 기준. 관련 자동 테스트 70개는 직전 실행에서 통과했다. 설정된 Supabase에는 댓글 신고 정책 마이그레이션을 적용했다. 실제 DB에서 두 자동 블라인드 조건, 논리 삭제 후 공개 조회 제외와 본문 보존, 관리자 제재·이의제기·복구를 확인했고 검증용 데이터는 롤백했다. 앱 변경은 `feat/comment` 작업 트리에 있다.

| 우선순위 | 확인 사항 | 보완 방향 |
| --- | --- | --- |
| 배포 전 | Next.js 16.5.1의 로컬 프로덕션 빌드는 통과했다. 기존 저장소 전체 TypeScript 검사에서 확인한 오류 87개는 배포 검사와 범위가 다르다. | 배포 환경의 `MODERATION_ADMIN_USER_IDS`를 확인하고, 관리자와 일반 계정으로 신고 목록·증거 열람의 접근 결과를 점검한다. |
| 운영 전 | 논리 삭제된 댓글 본문과 신고 당시 원문을 보존한다. 일반 보관 기간과 파기 기준은 미정이다. | 보관 대상·기간·파기 기준을 정하고, 협조 요청 진행 중인 자료는 처리 종료까지 보존하는 예외 절차를 마련한다. |
| 후속 UX | 자동 블라인드는 DB와 새 조회에 반영된다. 신고 성공 시 신고 버튼은 접수 메시지를 표시하며 열린 댓글 목록을 즉시 갱신하지 않는다. 이미 열어 둔 화면에는 다음 조회까지 본문이 남을 수 있다. | 신고한 화면에서 목록을 다시 조회하고, 댓글이 목록에서 빠져도 신고 접수 메시지를 확인할 수 있게 한다. 상품 상세·모달과 게시글 상세에서 확인한다. |

### 인증·권한·구매

- **새 세션의 인증 작업은 [기능별 인수인계 문서](docs/AUTH_HANDOFF.md)에서 시작한다.** Next.js BFF는 인증 API에만 적용한다. 일반 서비스 API는 백엔드로 직접 요청한다. 현재 백엔드는 Next.js Route Handler이며 향후 Express 또는 NestJS로 이관할 계획이다.
- 로그인 화면은 `POST /api/auth/login`을 사용한다. BFF는 같은 출처에서도 `EXPRESS_BACKEND_URL`의 `POST /api/authlogin`으로 HTTP 요청을 중계하고 응답 변환과 브라우저 쿠키 처리를 맡는다. 백엔드는 서버 전용 `AUTH_BFF_SECRET`을 확인한 뒤 계정 조회·비밀번호 검증·계정 상태 판단·토큰 발급을 수행한다. 기존 `/api/login`은 폐기했다. Kakao는 `/kakaoHandler` → `/api/oauth/kakao`에서 코드 교환·계정 조회/생성을 하고, 로컬 계정 연결 시 짧은 목적 제한 증명과 비밀번호를 확인한다.
- API의 `checkAuth`는 Authorization Bearer 또는 `accessToken` 쿠키를 읽고 JWT를 검증한다. `checkActiveSession`·`getAuthenticatedAccount` 또는 조회한 계정에 대한 `isActiveSessionAccount` 검사가 활성 상태와 세션 버전을 확인한다. Product/Board 수정·삭제와 프로필 작업 API는 서버에서 소유자를 확인한다. `src/proxy.ts`는 홈·프로필·관리자·로그인·가입 경로의 세션 처리를 보조한다. CSR의 `privateApi`는 `POST /api/auth/restore`, Proxy는 `POST /api/user/restore`를 사용한다.
- 로컬 토큰 발급은 access **15분**, refresh **14일**을 사용한다. refresh의 `familyId/jti`는 앱 프로세스의 `Map`에서 관리하는 경로가 있다. 인증 쿠키 옵션과 JWT 수명은 호출 경로별로 확인해야 한다. 회원 탈퇴는 기본 **7일** 유예와 재인증·취소 경로를 두고, 최종 단계에서 계정 프로필 익명화·상품 철회·Board 삭제 발행·아바타 정리·필요 시 Kakao 연결 해제를 처리한다.
- Pro 구매는 `ProductVersion` 단위이며 코인 또는 보너스 쿠폰을 차감하고 `ProductEntitlement`를 기록한다. 구매는 트랜잭션, 잔액 조건, 유니크 제약과 멱등 키를 사용한다. 활성 계정의 무료 상품 다운로드는 `736x/`, 권한이 있는 Pro 버전은 `original/`에 대해 **300초** S3 서명 URL을 반환한다. PortOne 코인 충전은 별도 `/api/pay` 흐름이다.

근거 [인증 함수](src/libs/server/auth.ts) · [로그인 BFF](src/app/api/auth/login/route.ts) · [토큰 저장](src/app/api/_lib/tokenService.ts) · [탈퇴 처리](src/libs/server/userDeletionFinalization.ts) · [구매 권한](src/libs/server/productEntitlements.ts) · [다운로드 권한](src/libs/server/productDownloads.ts)

## 3. 디렉터리와 핵심 파일 맵

| 변경할 기능 | 먼저 확인할 경로 |
| --- | --- |
| 공통 레이아웃·SSR·캐시 | [`src/app/layout.tsx`](src/app/layout.tsx), [`src/app/_utils/ReactQueryProvider.tsx`](src/app/_utils/ReactQueryProvider.tsx), [`src/app/_libs/`](src/app/_libs/), [`public/early_masonry.js`](public/early_masonry.js) |
| 홈·피드·검색 | [`src/app/page.tsx`](src/app/page.tsx), [`src/app/_components/MasonryFeed.tsx`](src/app/_components/MasonryFeed.tsx), [`src/app/product/_comonent/`](src/app/product/_comonent/), [`src/app/api/product/route.ts`](src/app/api/product/route.ts) |
| 상품 등록·미디어·수정 | [`src/app/upload/_component/`](src/app/upload/_component/), [`src/app/api/product/init/route.ts`](src/app/api/product/init/route.ts), [`src/app/api/product/[productId]/setting/route.ts`](<src/app/api/product/[productId]/setting/route.ts>) |
| 상품 상세·모달·구매 | [`src/app/product/[id]/`](<src/app/product/[id]/>), [`src/app/@modal/(.)product/[id]/`](<src/app/@modal/(.)product/[id]/>), [`src/app/api/product/[productId]/`](<src/app/api/product/[productId]/>), [`src/app/purchases/`](src/app/purchases/) |
| Board 목록·상세·작성·댓글 | [`src/app/board/`](src/app/board/), [`src/app/api/board/`](src/app/api/board/), [`src/app/api/chat/`](src/app/api/chat/) |
| 공개 프로필·계정 설정·아바타 | [`src/app/profile/`](src/app/profile/), [`src/app/api/user/`](src/app/api/user/), [`src/libs/profileAvatar.ts`](src/libs/profileAvatar.ts) |
| 인증·OAuth·세션 갱신 | [`src/libs/server/auth.ts`](src/libs/server/auth.ts), [`src/app/api/auth/`](src/app/api/auth/), [`src/app/api/oauth/`](src/app/api/oauth/), [`src/proxy.ts`](src/proxy.ts), [`src/libs/client/axiosIntercepotr.ts`](src/libs/client/axiosIntercepotr.ts) |
| DB·정리·재처리 | [`prisma/`](prisma/), [`src/libs/server/`](src/libs/server/), [`src/app/api/cron/`](src/app/api/cron/), [`scripts/`](scripts/) |
| main/DLQ Lambda | [`.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs`](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs), [`lambda-dlq-updated.mjs`](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-dlq-updated.mjs). 같은 폴더의 `dlq-lambda-current-code.md`는 이전 복사본이다. |
| 설계 기록·로컬 검증 | [`docs/superpowers/`](docs/superpowers/), [`.superpowers/sdd/`](.superpowers/sdd/), [Jest 설정](jest.config.ts), [`src/mocks/`](src/mocks/) |

로컬 인벤토리에는 `src`의 TS/TSX/JS 파일 **262개**, Route Handler 파일 **43개**, `page.tsx` **22개**, 테스트 파일 **8개**, SQL 마이그레이션 **16개**가 있다. 페이지 파일 개수에는 병렬 모달도 포함된다.

## 4. Next.js ↔ Lambda 계약과 환경변수

### HTTP와 SQS

| 인터페이스 | 현재 계약 |
| --- | --- |
| 업로드 티켓 | `POST /api/product/init`의 입력은 `{fileInfos: [{name, ext}]}`, 응답은 `{ok, tickets: [{url, fields, tempUrl}]}`. 이 응답의 `tempUrl`은 **`temp/`를 뺀 키**다. |
| 업로드 등록 | Product `POST /api/product`의 핵심 필드는 `title, description, hashtag, productAuth, ratio, tempKey`이며 `tempKey`에 **`temp/`를 포함**한다. Board `POST /api/board`는 `title, description, hashtags, category, urls: [{url}]`이며 `url`은 **접두사 없는 키**다. |
| 업로드 이벤트 | `{feenId: number, tableType: 'PRODUCT' 또는 'BOARD', tempKeys: [{boardImageId: {id: number}, tempUrl: string}]}`. SQS에서 `tempUrl`은 **`temp/`를 포함**한다. `boardImageId.id`는 BoardImage ID이고 Product 메시지에서는 Product ID를 채운다. 발행 코드는 `operation`을 생략한다. main과 DLQ는 명시적인 `PROCESS_IMAGES`도 허용하며 DLQ는 구형 단일 `tempKey`를 읽는다. |
| 이미지·아바타 객체 정리 | `{operation: 'DELETE_ASSETS', jobId, baseKeys: string[], temporaryKeys: string[], profileKeys?: string[]}`. `baseKeys`는 접두사 없이 전달하고 Lambda가 원본·파생 경로를 계산한다. 나머지는 지정 범위의 전체 객체 키를 받는다. |
| Board 전체 삭제 | `{operation: 'DELETE_BOARD', boardId: number}`. Lambda가 DB에서 이미지 키·상태를 다시 조회한다. |
| 아바타 처리 | `{operation: 'PROCESS_PROFILE_IMAGE', jobId: string}`. 경로·revision은 DB 작업을 기준으로 한다. 완료 RPC는 `finish_user_avatar_job(p_job_id, p_image_url, p_error)`다. |
| SQS 런타임 | Lambda는 `event.Records[].body`를 JSON으로 읽고 `{batchItemFailures: [{itemIdentifier: messageId}]}`를 반환한다. 배포 기록에는 main 이벤트 소스의 **ReportBatchItemFailures 활성화**, DLQ 쪽 **비활성화**가 명시되어 있다. 문서대로면 DLQ의 잡힌 오류는 로그·DB 기록을 시도한 뒤 소비되며, 호출 자체가 실패하면 재전달될 수 있다. AWS SQS 이벤트 매핑은 중복 처리가 가능하다. [AWS SQS 이벤트 소스 문서](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html) |

공용 TypeScript 이벤트 패키지는 없다. Next.js에서 Prisma 타입과 일부 로컬 Zod/TS 타입을 사용하고, Lambda는 별도 JavaScript 검사와 Supabase 테이블·RPC 이름을 사용한다. 따라서 **JSON 필드와 S3 키 규칙**, **DB 모델·문자열 상태**가 실질적인 공유 계약이다. `Product.status`와 `BoardImage.status`의 처리 상태, `Product.saleStatus`의 공개·판매 상태, `ProductVersion.status`의 버전 상태, `Board.deletionStatus`는 각각 별도로 해석해야 한다. 특히 `feenId` 철자, 키 접두사, `BoardImage` ID 의미를 변경하려면 양쪽 소비자를 함께 점검한다.

### 환경변수

| 범위 | 이름과 용도 |
| --- | --- |
| Next.js DB | `DATABASE_URL`은 Prisma 접속, `DIRECT_URL`은 Prisma 직접 연결 설정. 실제 pooler 사용 방식이나 연결 한도는 미확인이다. |
| Next.js AWS | `AWS_REGION`, `AWS_S3_BUCKET_NAME`, `AWS_SQS_QUEUE_URL`. 구형 R2 업로드에는 `NEXT_R2_S3_CLIENT_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` 참조도 남아 있다. |
| Next.js 인증·운영 | `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `EXPRESS_BACKEND_URL`, `AUTH_BFF_SECRET`, `ACCOUNT_ID_HMAC_SECRET`, `ACCOUNT_DELETION_GRACE_PERIOD_MS`, `CRON_SECRET`, `KAKAO_ADMIN_KEY`, `EMAIL_SERVICE`, `EMAIL_USER`, `EMAIL_PASSWORD`. |
| Next.js 공개 설정 | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_KAKAO_CLIENT_ID`, `NEXT_PUBLIC_KAKAO_REDIRECT_URI`. 코드에 `NEXT_PUBLIC_KAKAO_CLIENT_SECRET` 참조가 있어 서버 전용 이름으로 이전하고 배포물 노출 여부를 점검할 필요가 있다. [Next.js 환경변수 문서](https://nextjs.org/docs/14/app/building-your-application/configuring/environment-variables) |
| main·DLQ 공통 | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BUCKET_NAME`. `SOURCE_PREFIX`, `TARGET_474_PREFIX`, `TARGET_736_PREFIX`의 기본값은 각각 `original/`, `474x/`, `736x/`다. 서버·다운로드·CDN 경로 일부가 이 기본값을 하드코딩하므로 Lambda 변수만 바꾸면 경로가 어긋날 수 있다. |
| main 추가 | `PROFILE_IMAGE_CDN_URL`. 미설정 시 코드 내 CloudFront origin을 사용한다. 앱의 `AWS_S3_BUCKET_NAME`과 Lambda의 `BUCKET_NAME`은 같은 대상 버킷을 가리키도록 구성해야 한다. |

11월 17일 작업 기록은 사용자가 **Board 정상 삭제와 실패 상태 기록**을 확인했다고 명시한다. 당시 Board 재전송 경로에는 자동 스케줄러를 연결하지 않는 것으로 적혀 있다. 11월 30일 프로필 사진 작업 기록은 해당 작업에서 DB 마이그레이션과 AWS 배포를 실행하지 않았다고 명시한다. 현 운영 설정과 소스 버전은 배포 환경에서 확인해야 한다. [Board 작업 기록](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/progress.md) · [프로필 사진 작업 기록](.superpowers/sdd/2026-11-30-profile-image-management/progress.md)

## 5. 잠재적 병목과 정합성 이슈

| 우선순위 | 코드에서 확인한 현상과 영향 |
| --- | --- |
| 높음 | **Board 상세 GET의 읽기·쓰기 결합.** 동일 게시물의 `viewCount` 행에 쓰기가 집중된다. 상세 GET은 표시 가능한 댓글 수를 집계하고, 댓글 본문은 별도 커서 API에서 조회한다. 처리 중 2초 폴링도 조회수를 올린다. |
| 배포 확인 | **업로드 티켓.** `20261218090000_image_upload_tickets` 마이그레이션 적용 및 Prisma Client 생성 후 웹을 배포한다. DB 계정이 RLS가 켜진 테이블에 접근할 수 있는지 확인한다. 기존 티켓은 재발급이 필요하다. 사용한 티켓은 등록 시 삭제하고 미사용 만료 행은 같은 사용자가 다음 티켓을 요청할 때 지운다. 웹은 버려진 `temp/` 객체를 주기적으로 삭제하지 않는다. 배포 시 S3 Lifecycle 설정과 아바타·SQS·DLQ 처리에 필요한 보존 기간을 확인한다. DB 커밋 직후 프로세스가 종료된 경우 작성자가 직접 교체해야 할 수 있다. |
| 운영 반영 | **동시 중복 도착 시 파생본 정리 경쟁.** main Lambda는 조건부 갱신에 실패하면 현재 이미지 상태를 다시 읽고 다른 워커가 `READY`로 만든 파생본을 보존한다. DLQ Lambda도 이미지 키까지 조건에 포함하고 이미 `READY`가 된 파일을 보존한다. 중복·경합 결과는 배포 ZIP과 같은 의존성을 사용하는 로컬 테스트에서 재현해 검증했다. [AWS SQS 이벤트 소스 문서](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html) |
| 높음 | **디코딩과 이미지 수명 주기.** 일반 이미지 처리에서는 객체 전체를 버퍼로 만들고 이미지별로 통계·LQIP·두 번의 인코딩·원본 복사를 수행한다. SQS 배치의 레코드는 순차, Board 한 레코드의 이미지는 병렬이다. 일반 이미지에 아바타와 같은 명시적인 픽셀·프레임 한도가 없고 LQIP는 Board에도 계산되지만 저장하지 않는다. 버킷 내 임시/파생/철회 상품별 잔존량은 별도 계측이 필요하다. |
| 운영 반영 | **일반 AVIF 처리.** Sharp 0.35.6은 AVIF를 `format='heif'`, `compression='av1'`로 보고한다. 운영 main Lambda는 이 조합을 `avif`로 인식한다. 상품·게시판의 `READY` 전환과 474px·736px AVIF 출력은 운영 Lambda에 연결된 웹에서 확인했다. |
| 중간 | **목록·검색·브라우저 비용.** 홈의 ID 커서에는 명시적인 정렬이 없다. 프로필 상품은 ID 순서, Board 기본 목록은 작성일과 ID 순서를 사용한다. Board 목록은 매 페이지 count와 offset을 실행하며, 처리 중인 대표 이미지가 있으면 해당 조회가 주기적으로 반복된다. 검색은 Feen 제목·태그와 Board 제목·태그·본문에 부분 일치와 순위 계산을 적용한다. 홈과 Feen 검색은 가상화 후에도 누적된 카드의 위치를 계산한다. 검색 최적화는 배포 후 기준선과 전후 수치로 검증한다. |
| 중간 | **캐시와 응답 스키마.** 여러 SSR 화면이 Route Handler를 HTTP로 다시 부른다. Board·상품 상세는 `no-store`이고 홈 fetch에는 태그가 있지만 명시적 태그 무효화 사용은 확인되지 않았다. Board 목록 타입의 `data`와 실제 응답의 `boards`, `BoardPostList`의 데이터 존재 전제, 구형 `id/search`와 현재 `page` 계약이 어긋나는 지점은 기능 변경 시 주의한다. |
| 중간 | **인증과 DB 연결 비용.** 보호 API는 서명 검사 외에 사용자 DB 읽기가 있고, `GET /api/user`는 상세 계정 조회와 최신 아바타 작업 조회를 추가한다. 로컬 refresh `Map`은 프로세스 재시작·수평 확장·Express 위임과 일관성이 맞지 않을 수 있다. Supabase 연결 수는 Next 인스턴스·Prisma 풀에, Lambda의 DB 동시 호출량은 큐 처리 동시성에 영향을 받는다. |

근거 [Board 상세 API](<src/app/api/board/[boardId]/route.ts>) · [Product 목록/생성 API](src/app/api/product/route.ts) · [main Lambda](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs) · [스토리지 재전송](src/app/api/cron/storage-cleanups/route.ts)

## 6. 보안 검토

**결론. 현재 체크아웃에는 공개 운영 전에 수정 우선순위가 높은 문제가 있다.** 긍정적인 부분은 주요 변경 API의 소유권 확인, bcrypt, 목적 제한이 있는 재인증 증명, Pro 구매 권한의 DB 제약, 서명 URL, 아바타의 Origin·작업 소유권 확인과 변환 제한이다. 주요 게시판·상품 HTML 렌더링에서 `sanitize-html` 사용도 확인했다.

| 우선순위 | 정적 검토 결과 | 후속 변경에서의 기준 |
| --- | --- | --- |
| P0 | **결제 자격증명과 코인 충전.** `/api/pay`에 PortOne 자격증명이 하드코딩되어 있다. 현재 구현은 외부 결제 조회 결과의 금액을 비교하지만 결제 완료 상태, 본인 주문과의 결속, 중복 충전 방지가 확인되지 않는다. `PayDetail`에 외부 결제 식별자 유니크 제약도 확인되지 않는다. | 노출 가능 키를 교체하고 서버 비밀로 보관한다. 서버 생성 주문·사용자·외부 결제 ID·정산 상태를 검증한 뒤, 동일 결제의 적립이 DB 트랜잭션에서 한 번만 반영되도록 한다. |
| P0 | **운영 로그의 개인정보.** 홈 SSR에 사용자 응답 전체를 출력하는 로그가 남아 있다. 현재 `checkAuth`, 프로필 SSR, Kakao 처리의 실행 코드에서는 이전에 지적한 토큰·쿠키·OAuth 코드 출력 지점을 확인하지 못했다. | 홈의 사용자 응답 로그를 제거하고 배포 환경에서 인증 정보와 개인정보가 로그에 남는지 점검한다. 이전 로그를 수집한 환경은 접근 권한과 보존 범위를 확인한다. |
| 배포 확인 | **비밀번호 재설정.** 현재 `/api/find`는 재설정 토큰의 해시와 만료를 `AccountRecoveryRequest`에 기록하고, 재설정 API는 목적·만료·현재 비밀번호 지문을 확인해 토큰을 일회용으로 소모한다. | 배포 대상의 마이그레이션과 메일 설정으로 발송·재설정·재사용 거부를 확인한다. |
| 배포 확인 | **운영 의존성 보안 감사.** Next.js 앱의 `npm audit --omit=dev` 결과가 49개에서 2개로 줄었다. Critical과 High는 각각 0개이며, `@babel/runtime`(Moderate)과 `formidable`(Low)이 남아 있다. | `sanitize-html` 2.18.2가 Node.js 22.12 이상을 요구한다. 배포 빌드와 실행 환경은 이 버전 요건을 충족해야 한다. |
| P1 | **일반 업로드 검증과 소유권.** 사용자별 일회성 등록 티켓과 파일 수·확장자·서명 MIME 검증을 적용했다. S3 서명 자체는 유효기간 내 재사용할 수 있다. | 픽셀·프레임·라우트별 요청 한도와 레거시 R2 경로의 노출 필요성을 검토한다. |
| P1 | **세션과 OAuth 정책 분산.** 로그인 BFF·미들웨어 쿠키와 공통 쿠키 함수의 옵션이 다르다. 일반 Kakao 로그인 시작에는 세션에 묶인 `state` 사용이 보이지 않는다. 재인증 경로에는 서명된 목적별 `state`가 있다. `NEXT_PUBLIC_KAKAO_CLIENT_SECRET` 이름도 관리 대상이다. 로그인·복구·티켓·조회수에 대한 앱 레벨 요청 제한은 확인하지 못했다. | 쿠키 발급·회전·폐기 저장소를 일관화하고 일반 OAuth 왕복도 세션에 결속한다. 배포 번들·로그에 비밀이 포함되는지 확인하고 인증·업로드·공개 쓰기 경로의 남용 방어를 검증한다. |
| 배포 확인 | **공개 스토리지와 DB 권한.** Pro 원본 보호는 S3 직접 접근, CloudFront behavior, 원본 OAC 접근 범위와 함께 검증해야 한다. Lambda의 service-role 키는 높은 권한이고 실제 Supabase RLS·테이블 grants·S3/IAM·SQS 외부 발행 권한은 저장소만으로 판단할 수 없다. 아바타 RPC는 마이그레이션에서 공개 권한을 회수하고 `service_role`에 실행을 허용한다. | `original/`·`temp/`의 공개 접근 차단, 파생·아바타만 공개, 웹·워커 역할과 큐 발행자 최소 권한, 운영 DB의 RLS/권한 설정을 확인한다. |

근거 [결제 처리](src/app/api/pay/route.ts) · [계정 찾기](src/app/api/find/route.ts) · [JWT 검증](src/libs/server/auth.ts) · [Kakao OAuth](src/app/api/oauth/kakao/route.ts) · [Prisma 스키마](prisma/schema.prisma) · [아바타 RPC 권한](prisma/migrations/20261130120000_profile_image_management/migration.sql)

### 2026-12-11 운영 의존성 패치

| 기존 감사 결과 | 패키지와 의존 경로 |
| --- | --- |
| Critical 5 | `form-data`(Axios와 Firebase Admin), `tar`(bcrypt 설치), `fast-xml-parser`(Firebase Admin의 Cloud Storage), `protobufjs`(Firebase Firestore), `websocket-driver`(Firebase Realtime Database) |
| High 22 | 운영·빌드 경로의 `axios`, `jws`, `nanoid`, `nodemailer`, `sharp`, `ws`, `immutable`, `picomatch`, `source-map-js`. bcrypt 설치 경로의 `@mapbox/node-pre-gyp`, `brace-expansion`, `minimatch`. 개발 기능 경로의 `@fastify/busboy`, `@grpc/grpc-js`, `node-forge`, `lodash`, `browserslist`, `svgo`, `wrangler`, `miniflare`, `undici`, `zod`. |

`axios`, `bcrypt`, `jsonwebtoken`, `multer`, `nanoid`, `nodemailer`, `sharp`, `sass`, `sanitize-html`, `uuid`를 업데이트했다. 운영 라우트에서 참조하지 않는 Firebase·Quill과 Wrangler·번들 분석·SVG 변환 도구를 개발 의존성으로 이동했다. 감사 범위는 Next.js 앱의 운영 잠금 파일이며, 개발 의존성과 별도 배포되는 Lambda 패키지는 이 수치에 포함되지 않는다. Node.js 24.15.0에서 배포 빌드(정적 페이지 57/57)와 로그인·업로드·게시판 이미지 테스트 15개가 통과했다.

### 2026-12-12 Lambda 운영 배포와 의존성 감사

| 대상 | 배포·감사 결과 |
| --- | --- |
| main `image-resizer-function` | `nodejs22.x`·Linux ARM64용 패치 ZIP을 운영에 배포했다. S3 SDK **3.1189.0**, Supabase **2.105.4**, Sharp **0.35.6**을 포함한다. 기존 High 3개 패키지(`fast-xml-builder`, `ws`, `sharp`)를 제거하거나 업데이트했고, 배포한 잠금 파일의 `npm audit --omit=dev` 결과는 **0건**이다. AWS 배포 상태 `Active`·`Successful` 및 로컬 ZIP과 배포본의 SHA-256 일치를 확인했다. 기존 ZIP은 로컬에 롤백용으로 보관했다. |
| DLQ `image-market-dlq` | 기존 배포 ZIP을 읽기 전용으로 감사했다. **Critical 0건·High 0건**이며 `fast-xml-parser`(Moderate), `@aws-sdk/xml-builder`(Low)가 남아 있다. DLQ 코드, 의존성, SQS 트리거 설정을 유지했다. |

운영 main Lambda에 빈 이벤트를 보내 Node.js 22 ARM64에서 Sharp가 로드되는 것을 확인했다. 이어 전용 비공개 테스트 상품과 **800×500 PNG**로 SQS 형식의 이벤트를 Lambda에 직접 호출했다. 상품이 `READY`로 전환됐고 LQIP·대표색, S3 원본, **474×296** 및 **736×460** 파생 파일을 확인했다. Lambda가 임시 S3 객체를 삭제했고, 검증 후 테스트 DB 행과 나머지 테스트 S3 객체도 정리했다. [Lambda 패치·패키징 절차](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-s3-cleanup-patch.md)

이후 실제 운영 AWS·Supabase에 연결된 로컬 Next.js 프로덕션 웹에서 테스트 계정으로 PNG 한 장을 게시했다. 웹의 SQS 큐와 운영 main Lambda의 활성 트리거가 일치했고, 게시 직후 CloudWatch에서 정상 호출을 확인했다(KST 14:00:12, 요청 ID `f32c748d-3020-5f98-8d7e-171be733a349`). 상품은 `READY`로 전환됐고 S3 원본·474px·736px 이미지가 생성됐다. 브라우저 상품 상세에서 CloudFront의 736px 이미지가 로드되고 화면에 표시됐다. 검증 후 테스트 상품 한 건과 연결된 DB 행, 해당 상품의 S3 키 네 개가 모두 정리됐음을 확인했다.

같은 웹 환경에서 게시판 테스트 글에 **800×500 PNG 한 장**을 첨부해 게시했다. SQS를 거쳐 운영 main Lambda가 처리했고, CloudWatch에서 정상 호출을 확인했다(KST 14:04:44, 요청 ID `9ea21e6b-377b-5a26-9948-7dfdef591516`). `BoardImage`가 `READY`로 전환됐고 S3 원본·474px·736px 파생 파일이 생성됐다. 브라우저에서 목록 대표 썸네일과 상세 첨부 이미지가 모두 CloudFront에서 로드되어 화면에 표시됐다. 검증 후 이번 테스트 게시글과 연결된 DB 행, 해당 이미지의 S3 키 네 개만 정리했으며 잔여 행과 객체가 없음을 확인했다.

프로필 사진 변경도 같은 웹 환경에서 전용 테스트 계정으로 **640×400 PNG 한 장**을 업로드해 확인했다. SQS의 `PROCESS_PROFILE_IMAGE` 이벤트를 운영 main Lambda가 처리했고, CloudWatch 정상 호출(KST 14:12:54, 요청 ID `741467f9-20eb-5192-a351-046ffaff714a`), `UserAvatarJob`의 `COMPLETED` 전환과 새 사진 키 반영을 확인했다. 브라우저의 프로필 페이지와 상단 아바타에서 같은 CloudFront **256×256 WebP**가 로드되어 표시됐다. 검증 후 전용 테스트 계정, 아바타 처리·정리 기록과 관련 S3 객체만 정리했다. 기존 계정의 프로필 사진은 검증 전후 DB 값과 S3 객체를 대조해 그대로 보존됐음을 확인했다.

이미지 처리 실패 경로도 운영에서 검증했다. 디코딩할 수 없는 파일을 사용한 비공개 테스트 상품 한 건의 메시지를 기존 소스 SQS 큐에 한 번 발행했다. CloudWatch에서 같은 메시지 ID `3984bc27-dc86-4fc3-9284-8fea232cb99d`의 최초 처리 1회와 재시도 2회가 모두 실패한 것을 확인했다. 이후 운영 DLQ Lambda가 메시지를 처리해 상품 상태를 `FAILED`로 기록했고, 임시 S3 파일을 삭제했다(KST 14:22:31 DLQ 완료 로그). Lambda와 SQS 운영 설정은 그대로 유지했다. 검증 후 테스트용 계정과 비공개 상품만 삭제하고, 관련 S3 객체와 버전이 남아 있지 않음을 확인했다.

실패 후 작성자 복구는 별도로 `FAILED` 상태의 테스트 상품을 만들어 실제 웹에서 검증했다. 작성자가 상세 화면의 **이미지 다시 올리기**로 이동해 정상 PNG 한 장을 교체했다. 새 작업이 SQS를 거쳐 운영 main Lambda에서 처리됐고(KST 14:27:23, 요청 ID `310b40d9-e64c-555e-be97-234f3b2162f2`), **같은 상품 ID**가 `READY`로 전환됐다. S3 원본·474px·736px 생성과 임시 객체 삭제, 상세 화면에서 교체 이미지가 CloudFront를 통해 표시되는 것을 확인했다. 운영 설정은 변경하지 않았으며 이번 테스트 계정·상품·관련 DB 행과 S3 파일만 정리했다. 잔여 테스트 데이터를 확인해 모두 제거됐음을 검증했다.

#### 이미지 처리 후속 검증

- 게시판 작성자 복구를 실제 운영 AWS·Supabase에 연결된 로컬 프로덕션 웹에서 검증했다. 작성자가 `FAILED` 이미지를 편집 화면에서 새 PNG로 교체하자 같은 글의 새 `BoardImage`가 `PROCESSING`에서 `READY`로 전환됐다. 목록 썸네일과 상세 이미지가 CloudFront에서 로드됐으며, CloudWatch에서 업로드 직후 운영 main Lambda의 정상 호출을 확인했다(KST 15:21:39). 기존 실패 이미지 행이 제거됐고 편집 정리 작업이 `COMPLETED`였다. 검증 후 전용 계정·게시글·처리 기록과 관련 S3 객체 버전 및 삭제 마커만 정리했다.
- 이미지 없는 게시글 생성 시 웹에서 SQS 발행을 건너뛴다. 첨부가 있는 글의 기존 메시지와 발행 실패 복구는 그대로 동작하며, main Lambda 후보는 이전에 큐에 들어간 빈 게시판 메시지도 정상 종료한다.
- main과 DLQ Lambda 후보의 Node.js 22 회귀 검증 11건이 통과했다. 상품·게시판 중복 처리와 늦은 DLQ 처리에서 `READY` 이미지의 파생 파일이 보존됐고, 이전 DLQ 메시지가 새로 교체 중인 이미지 상태를 변경하지 않았다. 일반 AVIF 한 장씩으로 상품과 게시판 모두 `READY` 전환과 474px·736px AVIF 생성도 확인했다. S3와 Supabase 호출은 로컬 HTTP 모의 서버를 사용했다.
- 웹 배포 빌드와 관련 Jest 19개가 통과했다. 로컬 `build/lambda/`의 두 Linux ARM64 ZIP은 AWS Dry Run을 통과했고, 운영 배포 후 AWS 해시와 ZIP 해시가 일치했다. 운영 웹의 새 Next.js 빌드 배포는 남아 있다.

#### 중복 처리·AVIF 수정 운영 반영

2026-12-12에 두 운영 ZIP을 백업한 뒤 DLQ → main 순으로 코드만 갱신했다. 두 함수의 `Active`·`Successful` 상태와 빈 SQS 배치 응답을 확인했다. 현재 `CodeSha256`은 main `VdehcFcRHSfgVmD6ZaLTmty8RbUoF97pjLSYrKaI0hQ=`, DLQ `rDuXR1zObf9BZkeMQLKyhssGZTuC1Uw0QxU8Inx3OEQ=`다.

운영 AWS·Supabase에 연결된 로컬 프로덕션 웹에서 상품과 게시판에 AVIF를 한 장씩 올렸다. 두 이미지가 `READY`로 전환됐고 원본·474px·736px 객체의 `Content-Type`이 모두 `image/avif`였다. 상품 상세와 게시판 목록·상세에서 이미지가 표시됐다. CloudWatch에서 게시 직후 main Lambda 정상 호출을 확인했다(KST 15:33:05, 15:33:27). 같은 로컬 빌드에서 첨부 없는 게시글 등록과 `BoardImage` 행이 없는 것도 확인했다. SQS 발행 생략은 별도 라우트 테스트에서 검증했다. 검증 후 전용 계정·상품·게시글 두 건과 해당 이미지의 S3 키만 정리했다.

배포 후 실패 경로도 다시 확인했다. 정상 이미지로 디코딩할 수 없는 전용 테스트 파일 한 건의 메시지 `4f80be5f-b65a-46e0-8800-5b3e198f4642`가 main에서 최초 한 번과 재시도 두 번 실패했다. DLQ가 KST 15:38:07에 처리 완료를 기록했고(`56a4b024-cfd0-5fdc-9391-d3b222293e44`), 상품 `FAILED` 전환과 임시 S3 객체 삭제를 확인했다. 테스트용 계정·상품과 관련 S3 버전·삭제 마커까지 정리해 잔여 데이터가 없음을 확인했다.

#### Next.js 로컬 배포 모드 검증

`npm run build`가 통과해 정적 페이지 57개를 모두 생성했다. 이어 `npm run start`로 실행한 로컬 프로덕션 웹에서 첨부 없는 테스트 게시글 한 건을 등록하고, 게시판 목록과 상세에 정상 표시되는 것을 확인했다. DB의 `BoardImage` 행은 **0건**이었다. 로컬 SQS 기록 서버에 대조 요청 한 건이 집계되는 것을 확인한 뒤, 게시글 등록 전후 카운터가 1로 유지돼 해당 게시글의 SQS 발행 요청은 **0건**이었음을 확인했다. 테스트 글과 전용 계정만 정리했다. 공개 웹 배포와 운영 설정 변경은 없었다.

#### 운영 Lambda 롤백

현재 배포 직전의 코드와 의존성을 담은 롤백 ZIP은 아래와 같다. `build/`는 `.gitignore`에 포함돼 ZIP은 Git에 올라가지 않는다. ZIP이 보관된 환경에서 저장소 루트를 기준으로 복구한다.

| 함수 | 롤백 ZIP | AWS `CodeSha256` |
| --- | --- | --- |
| `image-resizer-function` | `build/lambda/rollback-image-resizer-function-d47a7708-c661-48dd-8b38-41a409db81ba.zip` | `GDP0X2QoEgdzRBK6JfLtDje4F4zYfg5dMazOrJFxqbg=` |
| `image-market-dlq` | `build/lambda/rollback-image-market-dlq-f0a6a2f4-ee90-4586-b049-aa7182afbfdf.zip` | `uSgSUZmRBLNpjaoPXwezhaIqcColNLTAcDHSuSrJLbI=` |

이전 보안 패치 전 main ZIP `build/lambda/rollback-image-resizer-fda6a6e5-ce3d-4f24-8fd2-ff52abdb2fcd.zip`은 역사적 백업이다. 이번 변경만 되돌릴 경우 위 표의 보안 패치 적용본을 사용한다.

```powershell
$functionName = 'image-resizer-function'
$rollbackZip = 'build/lambda/rollback-image-resizer-function-d47a7708-c661-48dd-8b38-41a409db81ba.zip'
$revision = aws lambda get-function-configuration --region ap-northeast-2 --function-name $functionName --query RevisionId --output text
if ($LASTEXITCODE -ne 0) { throw 'Could not read current Lambda revision' }
aws lambda update-function-code --region ap-northeast-2 --function-name $functionName --revision-id $revision --zip-file "fileb://$rollbackZip" --query '{Hash:CodeSha256,Update:LastUpdateStatus}'
if ($LASTEXITCODE -ne 0) { throw 'Lambda rollback upload failed' }
aws lambda wait function-updated-v2 --region ap-northeast-2 --function-name $functionName
if ($LASTEXITCODE -ne 0) { throw 'Lambda rollback did not complete' }
aws lambda get-function-configuration --region ap-northeast-2 --function-name $functionName --query '{State:State,Update:LastUpdateStatus,Hash:CodeSha256}'
```

DLQ를 복구할 때는 함수명과 ZIP 경로를 위 표의 DLQ 항목으로 바꾼다. 복구한 함수가 `Active`·`Successful`이고 `CodeSha256`이 표의 값과 일치하는지 확인한다. 이후 해당 Lambda에 빈 이벤트를 보내 초기화하고, 테스트 이미지로 처리 결과를 검증한다. [AWS CLI 코드 업데이트](https://docs.aws.amazon.com/cli/latest/reference/lambda/update-function-code.html) · [AWS CLI 배포 완료 대기](https://docs.aws.amazon.com/cli/latest/reference/lambda/wait/function-updated-v2.html)

## 7. 수치 기반 최적화

### 부하 산정 예시

**가정.** DAU **10,000명**, 1인 **2세션/일**, 세션당 홈 카드 **60개**, Board 목록 평균 **0.5페이지**, 일반 Product 상세 **1회**, 검색은 세션의 **25%**에서 **2페이지**. 일일 업로드 게시물은 DAU의 **1%**로 두고 Product **80건**과 Board **20건**으로 가정한다. Board마다 이미지 **3장**이다. 최대 시간대의 순간 피드 RPS는 일평균의 **10배**로 놓는다.

| 부하 | 가정에 따른 산정 |
| --- | --- |
| 홈 피드 API | `10,000 × 2 × ceil(60 ÷ 6)` = **200,000회/일**, 평균 **2.31 RPS**, 가정 피크 **23.1 RPS**. DAU 100,000명에서 패턴이 같으면 **200만 회/일**, 피크 **231 RPS**다. 캐시 적중, 추가 빈 페이지, 재조회는 기본 계산에서 제외했다. |
| Board 목록·검색 | Board 목록 **10,000회/일**, count와 목록 조회 각각 **10,000회/일**의 논리적 DB 작업. 검색 **10,000회/일**. SQL 문 수와 지연은 ORM 관계 로딩·실행 계획에서 따로 확인한다. |
| 상품 상세·조회수 | 상세 **20,000회/일**과 일반 상세 페이지에서 조회수 쓰기 최대 **20,000회/일**. 동일 상품에 집중되는 피크, 모달과 일반 상세의 진입 비율, 재조회는 별도 측정한다. |
| 이미지 전송량 | 카드 **120만 장/일**이 각 1회 내려오고 474px 파일 크기를 평균 **80 kB**로 가정하면 클라이언트로 **96 GB/일**이다. 바이트 적중률 **95%**면 같은 단순 모델의 origin 전송량은 **4.8 GB/일**이다. 상세·프로필 사진·브라우저 캐시·HTTP 오버헤드는 산정 범위 밖이다. |
| 업로드·변환 | 정상 첫 처리 기준 **100 SQS 메시지**, 이미지 **140장**, 원본·파생 최종 객체 **420개/일**. 워커에서 S3 Get + Copy + Put 2회는 **560회/일**이고, 성공한 메시지별 임시 키 일괄 삭제가 여기에 약 **100회/일** 추가된다. 브라우저의 S3 업로드 140회, 재처리와 정리 메시지는 별도다. |
| 처리 상태 폴링 | 2초 폴링의 활성 화면 **100개**가 동시에 대기하면 **50 RPS**가 추가된다. 지속 시간이 **20초**라면 화면당 약 **10회**를 추가 요청한다. Board 상세라면 조회수 쓰기도 그만큼 늘 수 있다. |

### 측정 순서와 변경 판단

| 순서 | 지금 계측할 값 | 수치가 뒷받침할 때의 변경 |
| --- | --- | --- |
| 1. Board 상세·조회수 | 상세 GET 요청 수와 SSR/폴링 비중, 쿼리별 p95, 인기 Board 행의 잠금 대기, 댓글 0·100·1,000건에서 댓글 집계 비용 비교. | 조회수 기록을 읽기와 분리하고, 인기글 쓰기 경합이 관측되면 중복 제거·배치 집계를 검토한다. |
| 2. 홈·검색·Board 목록 | API RPS·p50/p95/p99·오류율, SSR TTFB, 공용/개인화 응답 수, 상품 검색어 길이별 실행 계획과 버퍼 읽기, Board 페이지 **1/100/1,000**의 count·offset 비용. | 결정적인 정렬과 응답 `nextCursor`로 중복·빈 페이지 요청을 줄인다. 홈의 공용 데이터는 승인된 최신성 범위에서 캐시하거나 SSR의 자체 HTTP 홉을 줄인다. Board가 깊은 페이지에서 느려지면 **`(deletionStatus, createdAt, id)`**와 번호 이동 UX의 관계를 검토하고, 조인·삭제 계획에서 비용이 크면 **`BoardImage(boardId)`** 후보를 시험한다. 제목 부분 검색이 지배적이면 실제 한국어 검색 분포로 **`pg_trgm`**과 응답량을 비교한다. [PostgreSQL pg_trgm 문서](https://www.postgresql.org/docs/current/pgtrgm.html) |
| 3. 이미지와 CDN | 포맷별 474/736 응답 p50/p95 바이트, CDN 적중률·origin 요청, URL의 `w/q` 조합 수, 모바일 p75 LCP와 검색 카드의 로딩·404 비율. | 동일 파생 객체에 `w/q`가 캐시만 분할하면 cache policy 또는 URL을 단순화한다. LQIP가 쓰이지 않으면 피드 응답에서 제외했을 때 바이트를 비교한다. 모바일 이미지 비용이 크면 파일 포맷과 474/736 폭을 실제 화면 분포로 결정한다. [CloudFront 캐시 키 문서](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/controlling-the-cache-key.html) |
| 4. 워커 용량과 실패율 | 게시 요청→`READY` p50/p95, SQS 가장 오래된 메시지 나이·대기 건수, DLQ 유입·재처리 수, Lambda duration·memory·timeout, Supabase 요청률. 포맷과 **파일 크기 + 입력 픽셀 수**, Board 1장/3장, 신규/재전송을 구분한다. | 측정한 처리량으로 메모리와 SQS 동시성 상한을 조정한다. 느린 변환이 삭제 작업까지 밀어내면 큐 분리를 검토한다. 발행 공백·동시 중복 위험은 작업 기록과 멱등 처리부터 정리한다. |
| 5. 인증과 브라우저 | 세션 갱신 실패율·중복 호출, 로그인 RPS와 bcrypt 시간, Prisma 풀 대기·DB 연결 수, 피드 **60/300/1,000** 카드에서 DOM 수·메모리·스크롤 작업 시간. | 인증 경로와 공유 세션 저장 방식을 먼저 정리한다. 사용자 상태 확인의 의미를 보존하면서 중복 조회를 줄이고, 목록이 길어질 때 레이아웃 계산·캐시 페이지 보관 범위를 조정한다. [Supabase PostgreSQL 연결 문서](https://supabase.com/docs/guides/database/connecting-to-postgres) |

향후 용량 질문에서는 **DAU, 세션/일, 사용자당 조회 수, 피크 집중도, 동시 폴링 수, 데이터 행 수, 이미지 바이트·픽셀 분포, 허용 지연**을 입력으로 삼는다. 운영 수치가 확보되면 같은 부하에서 API·DB·CDN·SQS 지표를 함께 비교해 어느 계층이 먼저 한계에 도달하는지 판단한다.

### 프로필 상품 탭 SSR 병렬 조회 (향후 최적화 후보)

현재 `/profile/[name]`의 상품 탭은 `getUserInfo()` 응답으로 소유자를 판정한 뒤 `getUserProducts()`를 호출한다. 2026-12-16 실제 DB를 사용하는 로컬 프로덕션 빌드에서 비로그인으로 홈과 `/profile/2`를 각각 9회 요청했다. TTFB 중앙값은 홈 **116ms**, 프로필 **162ms**였다. 홈의 상품 API는 **104ms**, 프로필의 사용자 API와 상품 API는 각각 **75ms**, **76ms**였다. 프로필에서는 사용자 API가 끝난 **1~2ms 뒤**에 상품 API가 시작됐고, 사용자 API는 문서 요청당 한 번 호출됐다.

| 방문 조건 | 적용 후보 |
| --- | --- |
| 비로그인으로 확인된 방문 | `getUserInfo()`와 `getUserProducts(name, 0, false)`를 동시에 시작한다. 상품 응답은 공개 쿼리 키 `profileProductsKey(name, false)`로 하이드레이션한다. |
| 로그인 사용자가 다른 사람의 프로필을 열 때 | 서버에서 기존 액세스 토큰을 검증하고 토큰의 사용자 ID가 프로필 ID와 다르면 같은 공개 병렬 경로를 사용한다. 이 분기 판단에 별도 API나 DB 조회를 추가하지 않는다. |
| 본인 프로필일 가능성이 있거나 세션 상태를 확정하기 어려울 때 | 기존 조회 순서를 따른다. 프로필 API에서 소유자로 확인된 경우에만 `includeFailed=1`로 상품을 조회하고 `profileProductsKey(name, true)`로 하이드레이션한다. 상품 API의 활성 세션·소유권 검증과 `private, no-store` 정책을 유지한다. |

적용 후 동일한 데이터와 캐시 조건에서 TTFB·두 API의 시작 시간·요청 수를 전후 비교한다. 비로그인과 타인 방문에서는 공개 상품만 표시되는지, 본인 방문에서는 `READY`와 `FAILED` 상품이 계속 표시되는지 확인한다. 세션 갱신·로그아웃·계정 전환 후 공개 응답에 소유자 전용 데이터가 남지 않는지도 확인한다. 게시판 탭과 홈은 이 후보의 적용 범위에서 제외한다.

근거 [프로필 SSR](<src/app/profile/[name]/page.tsx#L74>) · [프로필 캐시 키](src/app/profile/_lib/profileQueries.ts) · [프로필 사용자 API](<src/app/api/user/[userId]/route.ts>) · [프로필 상품 API](<src/app/api/user/[userId]/products/route.ts>)

### 배포 후 검색 성능 검증 (추후 진행)

1. **기준선 수집.** 검색 기능 배포 후 Feen과 게시판을 구분해 실제 검색어 길이·결과 건수·카테고리·페이지 깊이·요청률 분포를 파악한다. API의 p50·p95·p99 응답 시간과 오류율을 기록한다. 게시판은 목록 조회와 총 건수 계산을 구분하고, 대표 쿼리의 `EXPLAIN (ANALYZE, BUFFERS)`는 운영 데이터를 대표하는 검증 환경에서 확인한다.
2. **병목에 맞춰 변경.** 제목·태그·게시판 본문 조회, 게시판의 총 건수 계산과 깊은 페이지 중 비용이 큰 구간부터 개선한다. 부분 문자열 검색이 병목일 때 `pg_trgm` 등 인덱스 후보를 비교하고, 짧은 한글 키워드와 카테고리가 있는 검색은 별도 구간으로 본다.
3. **같은 조건에서 개선 입증.** 동일한 데이터 스냅샷·검색어 세트·DB 사양·동시성·캐시 조건에서 변경 전후를 반복 측정한다. p95·p99와 처리량의 절대값과 개선율, 오류율과 DB 읽기량을 남긴다. 예상 상위 결과, 숨김 항목 제외, 결과 건수, 페이지 중복·누락도 비교해 기능 회귀를 확인한다.

**해시태그 저장 구조 비교.** 현재는 공개·카테고리 조건을 적용한 후보의 쉼표 구분 태그 문자열을 배열로 분리해 개별 태그를 비교한다. 태그 값 자체에 인덱스로 접근할 수 없으므로 후보가 많으면 분리·비교 비용이 커질 수 있다. 배포 후 기준선을 확보하면 현재 구조와 태그당 한 행을 저장하는 구조를 비교한다. 대안에서는 Feen에 `(정규화된 태그, 상품 ID)`, 게시판에 `(정규화된 태그, 게시글 ID)` 순의 B-tree 인덱스를 두고, 정확 일치 시 태그 인덱스에서 게시물 ID를 찾는 쿼리를 시험한다. `#태그` 단독과 제목·태그 혼합 검색, 인기·희소 태그를 나눠 실제 읽은 행·버퍼 수와 p95·p99를 측정한다. 인덱스 크기와 작성·수정 비용도 비교한 뒤 이관 여부를 결정한다.

현재 운영 기준선과 전후 비교 수치는 아직 없다. 위 항목은 배포 이후 별도로 수행할 작업이다.

## 8. 프로젝트에 대한 인상

이미지 중심 서비스의 비용 구조를 초기에 잘 잡았다. 브라우저가 S3로 직접 보내고 Lambda가 변환을 맡으므로 웹 요청이 파일 처리 시간에 묶이지 않는다. Pro 구매를 상품 자체와 분리된 버전 권한으로 저장한 점도 이미지 교체·판매 철회 이후 기존 구매자의 접근 정책을 표현하기 좋다. 최근 아바타의 revision과 RPC는 기존 업로드 경로보다 상태 전환과 재처리의 조건이 명확하다.

현재 가장 큰 부담은 기능 수보다 기능이 공유하는 경계에 있다. 조회수와 읽기가 묶인 Board 상세, 일반 업로드의 발행·중복 처리, 여러 세션 경로에서 같은 사건이 다르게 처리된다. 운영 전에는 결제·인증 문제를 먼저 다루고, 성능 개선은 Board 상세와 모바일 이미지 전송에서 실제 수치를 잡으면 우선순위가 가장 빨리 드러날 것으로 본다.
