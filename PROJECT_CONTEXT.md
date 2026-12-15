# Image Market 프로젝트 컨텍스트

초기 분석 **2026-12-01** (`fdd4a9a`) · 프로필 및 이미지 실패 복구 갱신 **2026-12-06** · 댓글 관리 및 신고 갱신 **2026-12-07** (`feat/comment`, 기준 커밋 `c4a08b0`와 작업 트리)

이미지 피드, 커뮤니티 게시판, 사용자 프로필, Pro 이미지 구매와 다운로드를 제공하는 Next.js 앱이다. 이미지 바이너리 전송은 브라우저와 S3 사이에서 이루어지고, 변환과 객체 정리는 SQS에 연결된 Lambda가 처리한다. 이 문서는 로컬 코드와 배포 기록을 기준으로 작성했다. 운영 AWS·Supabase·Express 설정, 트래픽, 비용, 데이터 분포는 확인하지 않았다. 부하 예시의 가정과 운영에서 계측할 값은 7절에 명시했다.

## 1. 아키텍처와 기술 스택

| 영역 | 현재 구현 |
| --- | --- |
| 웹 | Next.js **14.2.14**, React **18.3.1**, TypeScript **5.6.2**. `src/app`의 **App Router**를 사용한다. `page.tsx`와 `layout.tsx`가 페이지를 구성하고, `src/app/api/**/route.ts`가 백엔드 HTTP API를 구현한다. `@modal/(.)product/[id]`는 병렬·가로채기 라우트로 피드에서 상품 상세를 모달로 연다. 같은 URL로 바로 진입하면 독립 상품 상세 페이지가 열린다. |
| 프런트엔드 | 서버 컴포넌트가 주요 화면의 초기 데이터를 미리 가져오고 TanStack Query v5로 하이드레이션한다. 홈·프로필은 TanStack Virtual의 스크롤 위치를 이용한 커스텀 masonry 가상화를 쓴다. Tailwind, CSS/SCSS, React Hook Form, React Quill을 사용한다. |
| DB | **Supabase PostgreSQL**. Next.js는 **Prisma 5.20.0**으로 접근하고, main/DLQ Lambda는 **supabase-js v2**를 사용해 Data API와 RPC로 같은 DB를 갱신한다. 스키마와 마이그레이션은 `prisma/`에 있다. |
| 이미지 | **S3**에 임시 파일, 원본, 파생 이미지를 저장한다. **CloudFront**가 미리보기와 아바타를 제공하며 `next/image`는 커스텀 로더를 사용한다. **Sharp**로 디코딩·리사이즈·인코딩한다. 웹 lockfile의 Sharp는 **0.33.5**이고 Lambda 번들의 실제 버전은 별도 확인이 필요하다. |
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

1. **티켓 발급.** `/upload`와 `/board/upload` 등이 공유하는 `MetaDataEditor`가 `POST /api/product/init`에 `fileInfos`를 전송한다. 서버는 인증을 확인하고 `temp/<uuid>.<ext>`에 대해 **60초**, **10 MiB(10,485,760바이트)**, `Content-Type`이 `image/`로 시작하는 presigned POST를 발급한다. Product UI는 대표 이미지 **1장**, Board UI는 **최대 3장**을 다룬다. Board 수정에는 유지·추가 합계 3장 제한이 있고, Board 생성 API와 공용 티켓 API에서는 같은 개수 제한을 확인할 수 없다.
2. **브라우저 → S3 → 메타데이터 등록.** 브라우저가 S3에 직접 업로드하고 Next.js에 결과 키와 게시물 정보를 보낸다. Product는 `PROCESSING`으로 생성하고 조회수·태그·필요 시 Pro 버전을 만든다. Product의 `ratio`는 브라우저에서 계산해 전송한다. Board는 게시물·태그·조회수 초기 레코드·`BoardImage`를 트랜잭션에서 생성하고 이미지별로 `PROCESSING`을 기록한다. 생성·수정 API가 DB 기록 뒤 큐 메시지를 보낸다.
3. **main Lambda → S3·DB.** DB에서 객체 키와 현재 상태를 확인한 뒤 임시 객체를 읽는다. Sharp로 회전 정보를 반영해 폭 **474px**·**736px** 파생본을 만들며 작은 이미지는 확대하지 않는다. JPEG는 `.jpg`로 정규화하고 원본 바이트는 `original/<key>`로 복사한다. `dominantColor`는 RGB 채널 평균이고, LQIP는 **10×10px 이내** WebP data URL이다. Product는 정규화 키·색상·LQIP를, BoardImage는 키·색상을 저장하며 상태를 `READY`로 전환한다. Pro 활성 버전의 이미지 키도 동기화하고 임시 객체를 정리한다.
4. **실패 처리.** main은 SQS 레코드 단위 실패 목록을 반환한다. 재시도를 소진하면 DLQ Lambda가 최신·일치하는 작업의 상태를 확인하고 `FAILED` 기록과 S3 정리를 시도한다. 실패한 이미지와 연결된 Pro 버전도 처리한다. DB와 SQS는 별개라 발행 전후 실패 처리가 API마다 다르다. Product 생성은 `FAILED` 표시와 버전 상태 보정, Product 수정은 발행 실패 시 이전 내용·버전 복구, Board 생성은 실패 이미지 표시와 임시 객체 정리 작업 기록을 시도한다.
5. **삭제와 판매 철회.** Board 수정으로 제거한 파일은 `StorageCleanupJob`에 기록하고 `DELETE_ASSETS`로 처리한다. Board 전체 삭제는 `DELETE_PENDING`으로 바뀌면서 공개 조회에서 숨겨지고, `DELETE_BOARD`가 S3 정리 후 DB를 물리 삭제한다. DB 관계의 cascade로 이미지 레코드·댓글·태그·조회수 레코드가 삭제된다. DLQ에서도 Board 삭제를 한 번 더 시도하며 실패 시 `DELETE_FAILED`를 기록한다. Product 삭제는 `saleStatus=WITHDRAWN`으로 처리해 기존 구매자의 버전별 다운로드를 유지할 수 있다.

근거 [업로드 UI](src/app/upload/_component/MetaDataEditor.tsx) · [티켓 API](src/app/api/product/init/route.ts) · [상품 API](src/app/api/product/route.ts) · [게시판 API](src/app/api/board/route.ts) · [main Lambda](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs) · [DLQ Lambda](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-dlq-updated.mjs)

### 작성자의 이미지 실패 복구

| 화면 | 상태와 복구 동선 |
| --- | --- |
| 상품 상세 | 대표 이미지 한 장이 필수다. 일반 상세에서 `PROCESSING`은 기존 로딩 화면을, `FAILED`는 실패 안내를 보여준다. 실패한 상품의 작성자는 **이미지 다시 올리기**로 기존 상품 수정 화면에 이동해 새 대표 이미지를 저장한다. 홈 피드에는 `READY + ACTIVE` 상품만 들어가므로 홈에서 여는 상품 모달은 이 복구 동선에 포함하지 않는다. |
| 게시글 상세 | 본문·댓글과 정상 첨부는 계속 표시된다. `PROCESSING` 첨부는 스켈레톤, `FAILED` 첨부는 정적인 실패 표시가 나온다. 작성자는 **이미지 교체**로 기존 게시글 수정 화면을 열고 실패한 첨부만 제거한 뒤 새 이미지로 교체할 수 있다. 기존 수정 API가 유지할 첨부의 ID를 보존한다. |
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
| 이미지 검색 `/product?search=...` | 공통 헤더에서 Feen을 선택해 검색한다. 전용 검색 API가 제목과 해시태그를 조사해 한 번에 **6개**와 다음 커서를 반환한다. 결과는 홈과 같은 가상화·CDN 이미지 경로를 사용하고 상품 상세로 이동한다. |
| 게시판 `/board?page=1` | 검색어 없이 열면 기존 목록 API에서 카테고리를 적용해 최신순으로 조회한다. 검색어가 있으면 전용 검색 API에서 관련도순으로 조회한다. SSR과 화면은 같은 검색 조건으로 **7개**와 총 건수·페이지 정보를 읽는다. 사이드바 인기글·키워드와 홈 트렌딩에는 고정 데이터가 있다. |
| 상세와 댓글 | Product 상세 API는 `ACTIVE` 상품의 작성자·조회수·태그·활성 버전 정보를 반환한다. 일반 상세 페이지는 별도 POST로 조회수를 기록한다. Board 상세 SSR·클라이언트는 같은 GET을 사용하며, 해당 GET은 조회수 증가와 **전체 댓글** 읽기를 한 트랜잭션에서 수행한다. 별도 Product/Board 댓글 API도 `comment` ID 커서로 **3개**씩 조회한다. 일반 Product 상세와 Board 상세는 이미지 처리 중 **2초**마다 상세를 다시 읽는다. |

홈·프로필은 주로 `474x/<key>`, 상세·모달은 `736x/<key>`를 사용한다. 홈·프로필 카드의 색상 배경에는 `dominantColor`가 사용된다. Product API는 LQIP도 반환하지만 해당 카드들의 Next Image blur 처리는 주석 상태다. 커스텀 로더는 CloudFront URL에 `w`, `q`를 붙인다. 이 값이 실제 변환과 캐시 키에 반영되는지는 CDN 설정에 달려 있다.

근거 [홈 SSR](src/app/page.tsx) · [masonry](src/app/_components/MasonryFeed.tsx) · [상품 검색](src/app/product/page.tsx) · [공통 헤더 검색](src/app/_components/SearchInput.tsx) · [Board 목록](src/app/board/_component/BoardPostList.tsx) · [이미지 로더](<src/app/product/[id]/_lib/llTest.js>)

#### 공통 헤더와 프로필 진입

- 홈과 공개 프로필은 서버에서 확인한 로그인 상태로 각 페이지의 공통 헤더를 렌더링한다. 공개 프로필을 처음 열면 로그인 방문자는 본인의 아바타와 프로필 링크를, 비로그인 방문자는 로그인 링크를 첫 HTML에서 받는다. 프로필 페이지가 헤더를 렌더링할 때 루트 레이아웃은 중복 헤더를 표시하지 않는다. 프로필 설정을 비롯한 다른 경로는 루트 헤더를 사용한다.
- 공통 헤더에서는 **구매 내역**과 **신고 관리** 링크를 제거했다. 로그인 사용자의 **댓글 신고 내역** 진입점은 알림 아이콘에 있다. 구매 내역의 기존 경로는 `/purchases`이며, 내 프로필 상단에 둘 버튼과 별도 관리자 화면은 [구매 내역 진입점과 관리자 대시보드 설계](docs/superpowers/specs/2026-12-15-profile-and-admin-dashboard-design.md)에 정리했다.
- 프로필 상품·게시글 탭을 로그인과 비로그인 상태로 직접 열어 Next 문서 응답에 올바른 헤더가 하나씩 들어가는 것을 확인했다. 헤더·프로필 테스트 18개와 `npm run build`가 통과했다.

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
| 배포 전 | 저장소 전체 TypeScript 검사에서 오류 87개가 확인됐다. 관련 테스트 통과와 별개로 배포 빌드 성공 여부는 확인이 필요하다. | 배포에 쓰는 설정으로 빌드를 실행하고 차단 오류를 확인한다. 배포 DB의 `ModerationAdmin`을 확인하고, 관리자와 일반 계정으로 신고 목록·증거 열람의 접근 결과를 점검한다. |
| 운영 전 | 논리 삭제된 댓글 본문과 신고 당시 원문을 보존한다. 일반 보관 기간과 파기 기준은 미정이다. | 보관 대상·기간·파기 기준을 정하고, 협조 요청 진행 중인 자료는 처리 종료까지 보존하는 예외 절차를 마련한다. |
| 후속 UX | 자동 블라인드는 DB와 새 조회에 반영된다. 신고 성공 시 신고 버튼은 접수 메시지를 표시하며 열린 댓글 목록을 즉시 갱신하지 않는다. 이미 열어 둔 화면에는 다음 조회까지 본문이 남을 수 있다. | 신고한 화면에서 목록을 다시 조회하고, 댓글이 목록에서 빠져도 신고 접수 메시지를 확인할 수 있게 한다. 상품 상세·모달과 게시글 상세에서 확인한다. |

### 인증·권한·구매

- 로그인 화면은 `POST /api/auth/login`을 사용한다. 로컬 사용자·탈퇴 상태를 Prisma로 확인한 뒤 일반 로그인은 `EXPRESS_BACKEND_URL`의 `/api/authlogin`에 위임한다. 저장소 내 별도 `/api/login`·`/api/authlogin`도 활성 Route Handler다. Kakao는 `/kakaoHandler` → `/api/oauth/kakao`에서 코드 교환·계정 조회/생성을 하고, 로컬 계정 연결 시 짧은 목적 제한 증명과 비밀번호를 확인한다.
- API의 `checkAuth`는 Authorization Bearer 또는 `accessToken` 쿠키를 읽고 JWT 서명·목적 제한·사용자 ID를 확인한 뒤 DB에서 활성 계정인지 검사한다. Product/Board 수정·삭제와 프로필 작업 API는 서버에서 소유자를 확인한다. `src/middleware.ts`는 홈·프로필·로그인·가입 경로의 세션 확인·재발급을 보조한다. 로그인 화면 및 인터셉터가 사용하는 BFF 경로와, 미들웨어·기존 fetcher의 로컬 재발급 경로가 공존한다.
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
| 인증·OAuth·세션 갱신 | [`src/libs/server/auth.ts`](src/libs/server/auth.ts), [`src/app/api/auth/`](src/app/api/auth/), [`src/app/api/oauth/`](src/app/api/oauth/), [`src/middleware.ts`](src/middleware.ts), [`src/libs/client/axiosIntercepotr.ts`](src/libs/client/axiosIntercepotr.ts) |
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
| Next.js 인증·운영 | `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `EXPRESS_BACKEND_URL`, `ACCOUNT_ID_HMAC_SECRET`, `ACCOUNT_DELETION_GRACE_PERIOD_MS`, `CRON_SECRET`, `KAKAO_ADMIN_KEY`, `EMAIL_SERVICE`, `EMAIL_USER`, `EMAIL_PASSWORD`. |
| Next.js 공개 설정 | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_KAKAO_CLIENT_ID`, `NEXT_PUBLIC_KAKAO_REDIRECT_URI`. 코드에 `NEXT_PUBLIC_KAKAO_CLIENT_SECRET` 참조가 있어 서버 전용 이름으로 이전하고 배포물 노출 여부를 점검할 필요가 있다. [Next.js 환경변수 문서](https://nextjs.org/docs/14/app/building-your-application/configuring/environment-variables) |
| main·DLQ 공통 | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BUCKET_NAME`. `SOURCE_PREFIX`, `TARGET_474_PREFIX`, `TARGET_736_PREFIX`의 기본값은 각각 `original/`, `474x/`, `736x/`다. 서버·다운로드·CDN 경로 일부가 이 기본값을 하드코딩하므로 Lambda 변수만 바꾸면 경로가 어긋날 수 있다. |
| main 추가 | `PROFILE_IMAGE_CDN_URL`. 미설정 시 코드 내 CloudFront origin을 사용한다. 앱의 `AWS_S3_BUCKET_NAME`과 Lambda의 `BUCKET_NAME`은 같은 대상 버킷을 가리키도록 구성해야 한다. |

11월 17일 작업 기록은 사용자가 **Board 정상 삭제와 실패 상태 기록**을 확인했다고 명시한다. 당시 Board 재전송 경로에는 자동 스케줄러를 연결하지 않는 것으로 적혀 있다. 11월 30일 프로필 사진 작업 기록은 해당 작업에서 DB 마이그레이션과 AWS 배포를 실행하지 않았다고 명시한다. 현 운영 설정과 소스 버전은 배포 환경에서 확인해야 한다. [Board 작업 기록](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/progress.md) · [프로필 사진 작업 기록](.superpowers/sdd/2026-11-30-profile-image-management/progress.md)

## 5. 잠재적 병목과 정합성 이슈

| 우선순위 | 코드에서 확인한 현상과 영향 |
| --- | --- |
| 높음 | **Board 상세 GET의 읽기·쓰기 결합.** 동일 게시물의 `viewCount` 행에 쓰기가 집중된다. 상세 SSR·조회·폴링이 전체 댓글을 포함하므로 댓글 수에 따라 응답이 커지고, 댓글 전용 API와 중복 전송된다. 처리 중 2초 폴링도 조회수를 올린다. |
| 높음 | **업로드의 DB 커밋과 큐 발행 사이 공백.** 일반 업로드의 발행 누락·프로세스 종료는 처리 상태나 임시 객체를 남길 수 있다. Product 생성의 레코드 쓰기는 여러 작업으로 나뉘고 Board 생성은 이미지가 0장이어도 빈 업로드 메시지를 발행하지만 main은 빈 `tempKeys`를 거부한다. Board 이미지 정리 실패는 현재 `profileKeys` 필터가 있는 storage-cleanups 재전송 API의 대상 범위도 확인해야 한다. |
| 높음 | **동시 중복 도착 시 파생본 정리 경쟁.** 같은 업로드를 두 작업이 모두 `PROCESSING`으로 읽고 같은 키에 쓰는 경우, 조건부 DB 갱신에서 진 작업의 분기가 승자가 참조 중인 S3 결과물을 삭제할 수 있다. 소스가 보장하는 중복 전달 특성상 상태 확인과 객체 삭제의 경계를 검토해야 한다. [AWS SQS 이벤트 소스 문서](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html) |
| 높음 | **디코딩과 이미지 수명 주기.** 일반 이미지 처리에서는 객체 전체를 버퍼로 만들고 이미지별로 통계·LQIP·두 번의 인코딩·원본 복사를 수행한다. SQS 배치의 레코드는 순차, Board 한 레코드의 이미지는 병렬이다. 일반 이미지에 아바타와 같은 명시적인 픽셀·프레임 한도가 없고 LQIP는 Board에도 계산되지만 저장하지 않는다. 버킷 내 임시/파생/철회 상품별 잔존량은 별도 계측이 필요하다. |
| 중간 | **일반 AVIF 경로의 형식 불일치.** 로컬 Sharp 0.33.5에서 생성한 소형 AVIF는 `metadata().format='heif'`, `compression='av1'`을 반환했다. 아바타 핸들러는 이를 허용하지만 일반 핸들러의 허용 목록은 `avif`만 포함해, 같은 디코더 동작을 하는 Lambda에서는 정상 AVIF가 실패할 수 있다. Lambda 번들·배포 구성은 별도 확인한다. |
| 중간 | **목록·검색·브라우저 비용.** 홈의 ID 커서에는 명시적인 정렬이 없다. 프로필 상품은 ID 순서, Board 기본 목록은 작성일과 ID 순서를 사용한다. Board 목록은 매 페이지 count와 offset을 실행하며, 처리 중인 대표 이미지가 있으면 해당 조회가 주기적으로 반복된다. 검색은 Feen 제목·태그와 Board 제목·태그·본문에 부분 일치와 순위 계산을 적용한다. 홈과 Feen 검색은 가상화 후에도 누적된 카드의 위치를 계산한다. 검색 최적화는 배포 후 기준선과 전후 수치로 검증한다. |
| 중간 | **캐시와 응답 스키마.** 여러 SSR 화면이 Route Handler를 HTTP로 다시 부른다. Board·상품 상세는 `no-store`이고 홈 fetch에는 태그가 있지만 명시적 태그 무효화 사용은 확인되지 않았다. Board 목록 타입의 `data`와 실제 응답의 `boards`, `BoardPostList`의 데이터 존재 전제, 구형 `id/search`와 현재 `page` 계약이 어긋나는 지점은 기능 변경 시 주의한다. |
| 중간 | **인증과 DB 연결 비용.** 보호 API는 서명 검사 외에 사용자 DB 읽기가 있고, `GET /api/user`는 상세 계정 조회와 최신 아바타 작업 조회를 추가한다. 로컬 refresh `Map`은 프로세스 재시작·수평 확장·Express 위임과 일관성이 맞지 않을 수 있다. Supabase 연결 수는 Next 인스턴스·Prisma 풀에, Lambda의 DB 동시 호출량은 큐 처리 동시성에 영향을 받는다. |

근거 [Board 상세 API](<src/app/api/board/[boardId]/route.ts>) · [Product 목록/생성 API](src/app/api/product/route.ts) · [main Lambda](.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs) · [스토리지 재전송](src/app/api/cron/storage-cleanups/route.ts)

## 6. 보안 검토

**결론. 현재 체크아웃에는 공개 운영 전에 수정 우선순위가 높은 문제가 있다.** 긍정적인 부분은 주요 변경 API의 소유권 확인, bcrypt, 목적 제한이 있는 재인증 증명, Pro 구매 권한의 DB 제약, 서명 URL, 아바타의 Origin·작업 소유권 확인과 변환 제한이다. 주요 게시판·상품 HTML 렌더링에서 `sanitize-html` 사용도 확인했다.

| 우선순위 | 정적 검토 결과 | 후속 변경에서의 기준 |
| --- | --- | --- |
| P0 | **결제 자격증명과 코인 충전.** `/api/pay`에 PortOne 자격증명이 하드코딩되어 있다. 현재 구현은 외부 결제 조회 결과의 금액을 비교하지만 결제 완료 상태, 본인 주문과의 결속, 중복 충전 방지가 확인되지 않는다. `PayDetail`에 외부 결제 식별자 유니크 제약도 확인되지 않는다. | 노출 가능 키를 교체하고 서버 비밀로 보관한다. 서버 생성 주문·사용자·외부 결제 ID·정산 상태를 검증한 뒤, 동일 결제의 적립이 DB 트랜잭션에서 한 번만 반영되도록 한다. |
| P0 | **로그에 인증 정보와 개인정보.** `checkAuth`는 쿠키·헤더 access token을 출력한다. 프로필 SSR은 쿠키 객체를, 홈 SSR은 이메일 등 사용자 응답을, Kakao 경로는 OAuth 코드와 사용자 정보를 로그에 남긴다. | 토큰·쿠키·OAuth 코드·개인정보를 로그에서 제거한다. 해당 경로를 운영했다면 접근 권한·보존 로그·로그 노출 범위를 확인한다. |
| P0 | **비밀번호 찾기 증명의 권한 범위.** `/api/find`는 이메일용으로 일반 access token과 같은 서명 경로를 사용한다. `createAccessToken`은 `purpose`를 포함하지 않고 `checkAuth`도 `type`으로 이를 구분하지 않는다. 이 증명이 유출되면 유효 기간 내 일반 보호 API에서 인증 정보로 처리될 수 있다. | 비밀번호 재설정은 일회용·목적 제한·만료가 있는 별도 증명으로 처리하고, 일반 API는 세션용 증명만 허용한다. |
| P0 | **지원 종료된 Next.js 버전.** manifest와 lockfile 모두 14.2.14다. 공식 보안 공지의 App Router DoS 수정은 14.2.35에 들어갔으며 지원 정책상 14.x는 지원 종료 상태다. | 패치된 지원 버전으로 이전하고 로그인·모달·SSR·미들웨어 회귀를 확인한다. [공식 보안 공지](https://nextjs.org/blog/security-update-2025-12-11) · [지원 정책](https://nextjs.org/support-policy) |
| P1 | **일반 업로드 검증과 소유권.** 일반 티켓은 로그인·길이·MIME 접두사를 제한하지만 파일 수·확장자 허용 목록·요청 제한이 보이지 않는다. 등록·수정은 전달받은 임시 키가 실제로 그 사용자에게 발급됐는지 확인하지 않는다. 레거시 R2 멀티파트 라우트도 활성이다. | 아바타처럼 사용자 소유 티켓·키·만료·완료 상태를 서버에서 연결한다. 픽셀·프레임·파일 수·라우트별 요청 한도와 레거시 경로의 노출 필요성을 검토한다. |
| P1 | **세션과 OAuth 정책 분산.** 로그인 BFF·미들웨어 쿠키와 공통 쿠키 함수의 옵션이 다르다. 일반 Kakao 로그인 시작에는 세션에 묶인 `state` 사용이 보이지 않는다. 재인증 경로에는 서명된 목적별 `state`가 있다. `NEXT_PUBLIC_KAKAO_CLIENT_SECRET` 이름도 관리 대상이다. 로그인·복구·티켓·조회수에 대한 앱 레벨 요청 제한은 확인하지 못했다. | 쿠키 발급·회전·폐기 저장소를 일관화하고 일반 OAuth 왕복도 세션에 결속한다. 배포 번들·로그에 비밀이 포함되는지 확인하고 인증·업로드·공개 쓰기 경로의 남용 방어를 검증한다. |
| 배포 확인 | **공개 스토리지와 DB 권한.** Pro 원본 보호는 S3 직접 접근, CloudFront behavior, 원본 OAC 접근 범위와 함께 검증해야 한다. Lambda의 service-role 키는 높은 권한이고 실제 Supabase RLS·테이블 grants·S3/IAM·SQS 외부 발행 권한은 저장소만으로 판단할 수 없다. 아바타 RPC는 마이그레이션에서 공개 권한을 회수하고 `service_role`에 실행을 허용한다. | `original/`·`temp/`의 공개 접근 차단, 파생·아바타만 공개, 웹·워커 역할과 큐 발행자 최소 권한, 운영 DB의 RLS/권한 설정을 확인한다. |

근거 [결제 처리](src/app/api/pay/route.ts) · [계정 찾기](src/app/api/find/route.ts) · [JWT 검증](src/libs/server/auth.ts) · [Kakao OAuth](src/app/api/oauth/kakao/route.ts) · [Prisma 스키마](prisma/schema.prisma) · [아바타 RPC 권한](prisma/migrations/20261130120000_profile_image_management/migration.sql)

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
| 1. Board 상세·조회수 | 상세 GET 요청 수와 SSR/폴링 비중, 쿼리별 p95, 인기 Board 행의 잠금 대기, 댓글 0·100·1,000건에서 응답 바이트 비교. | 상세 API에서 전체 댓글 반환을 빼고 3개씩 읽는 기존 API를 사용한다. 조회수 기록을 읽기와 분리하고, 인기글 쓰기 경합이 관측되면 중복 제거·배치 집계를 검토한다. |
| 2. 홈·검색·Board 목록 | API RPS·p50/p95/p99·오류율, SSR TTFB, 공용/개인화 응답 수, 상품 검색어 길이별 실행 계획과 버퍼 읽기, Board 페이지 **1/100/1,000**의 count·offset 비용. | 결정적인 정렬과 응답 `nextCursor`로 중복·빈 페이지 요청을 줄인다. 홈의 공용 데이터는 승인된 최신성 범위에서 캐시하거나 SSR의 자체 HTTP 홉을 줄인다. Board가 깊은 페이지에서 느려지면 **`(deletionStatus, createdAt, id)`**와 번호 이동 UX의 관계를 검토하고, 조인·삭제 계획에서 비용이 크면 **`BoardImage(boardId)`** 후보를 시험한다. 제목 부분 검색이 지배적이면 실제 한국어 검색 분포로 **`pg_trgm`**과 응답량을 비교한다. [PostgreSQL pg_trgm 문서](https://www.postgresql.org/docs/current/pgtrgm.html) |
| 3. 이미지와 CDN | 포맷별 474/736 응답 p50/p95 바이트, CDN 적중률·origin 요청, URL의 `w/q` 조합 수, 모바일 p75 LCP와 검색 카드의 로딩·404 비율. | 동일 파생 객체에 `w/q`가 캐시만 분할하면 cache policy 또는 URL을 단순화한다. LQIP가 쓰이지 않으면 피드 응답에서 제외했을 때 바이트를 비교한다. 모바일 이미지 비용이 크면 파일 포맷과 474/736 폭을 실제 화면 분포로 결정한다. [CloudFront 캐시 키 문서](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/controlling-the-cache-key.html) |
| 4. 워커 용량과 실패율 | 게시 요청→`READY` p50/p95, SQS 가장 오래된 메시지 나이·대기 건수, DLQ 유입·재처리 수, Lambda duration·memory·timeout, Supabase 요청률. 포맷과 **파일 크기 + 입력 픽셀 수**, Board 1장/3장, 신규/재전송을 구분한다. | 측정한 처리량으로 메모리와 SQS 동시성 상한을 조정한다. 느린 변환이 삭제 작업까지 밀어내면 큐 분리를 검토한다. 발행 공백·동시 중복 위험은 작업 기록과 멱등 처리부터 정리한다. |
| 5. 인증과 브라우저 | 세션 갱신 실패율·중복 호출, 로그인 RPS와 bcrypt 시간, Prisma 풀 대기·DB 연결 수, 피드 **60/300/1,000** 카드에서 DOM 수·메모리·스크롤 작업 시간. | 인증 경로와 공유 세션 저장 방식을 먼저 정리한다. 사용자 상태 확인의 의미를 보존하면서 중복 조회를 줄이고, 목록이 길어질 때 레이아웃 계산·캐시 페이지 보관 범위를 조정한다. [Supabase PostgreSQL 연결 문서](https://supabase.com/docs/guides/database/connecting-to-postgres) |

향후 용량 질문에서는 **DAU, 세션/일, 사용자당 조회 수, 피크 집중도, 동시 폴링 수, 데이터 행 수, 이미지 바이트·픽셀 분포, 허용 지연**을 입력으로 삼는다. 운영 수치가 확보되면 같은 부하에서 API·DB·CDN·SQS 지표를 함께 비교해 어느 계층이 먼저 한계에 도달하는지 판단한다.

### 배포 후 검색 성능 검증 (추후 진행)

1. **기준선 수집.** 검색 기능 배포 후 Feen과 게시판을 구분해 실제 검색어 길이·결과 건수·카테고리·페이지 깊이·요청률 분포를 파악한다. API의 p50·p95·p99 응답 시간과 오류율을 기록한다. 게시판은 목록 조회와 총 건수 계산을 구분하고, 대표 쿼리의 `EXPLAIN (ANALYZE, BUFFERS)`는 운영 데이터를 대표하는 검증 환경에서 확인한다.
2. **병목에 맞춰 변경.** 제목·태그·게시판 본문 조회, 게시판의 총 건수 계산과 깊은 페이지 중 비용이 큰 구간부터 개선한다. 부분 문자열 검색이 병목일 때 `pg_trgm` 등 인덱스 후보를 비교하고, 짧은 한글 키워드와 카테고리가 있는 검색은 별도 구간으로 본다.
3. **같은 조건에서 개선 입증.** 동일한 데이터 스냅샷·검색어 세트·DB 사양·동시성·캐시 조건에서 변경 전후를 반복 측정한다. p95·p99와 처리량의 절대값과 개선율, 오류율과 DB 읽기량을 남긴다. 예상 상위 결과, 숨김 항목 제외, 결과 건수, 페이지 중복·누락도 비교해 기능 회귀를 확인한다.

**해시태그 저장 구조 비교.** 현재는 공개·카테고리 조건을 적용한 후보의 쉼표 구분 태그 문자열을 배열로 분리해 개별 태그를 비교한다. 태그 값 자체에 인덱스로 접근할 수 없으므로 후보가 많으면 분리·비교 비용이 커질 수 있다. 배포 후 기준선을 확보하면 현재 구조와 태그당 한 행을 저장하는 구조를 비교한다. 대안에서는 Feen에 `(정규화된 태그, 상품 ID)`, 게시판에 `(정규화된 태그, 게시글 ID)` 순의 B-tree 인덱스를 두고, 정확 일치 시 태그 인덱스에서 게시물 ID를 찾는 쿼리를 시험한다. `#태그` 단독과 제목·태그 혼합 검색, 인기·희소 태그를 나눠 실제 읽은 행·버퍼 수와 p95·p99를 측정한다. 인덱스 크기와 작성·수정 비용도 비교한 뒤 이관 여부를 결정한다.

현재 운영 기준선과 전후 비교 수치는 아직 없다. 위 항목은 배포 이후 별도로 수행할 작업이다.

## 8. 프로젝트에 대한 인상

이미지 중심 서비스의 비용 구조를 초기에 잘 잡았다. 브라우저가 S3로 직접 보내고 Lambda가 변환을 맡으므로 웹 요청이 파일 처리 시간에 묶이지 않는다. Pro 구매를 상품 자체와 분리된 버전 권한으로 저장한 점도 이미지 교체·판매 철회 이후 기존 구매자의 접근 정책을 표현하기 좋다. 최근 아바타의 revision과 RPC는 기존 업로드 경로보다 상태 전환과 재처리의 조건이 명확하다.

현재 가장 큰 부담은 기능 수보다 기능이 공유하는 경계에 있다. 조회수와 읽기가 묶인 Board 상세, 일반 업로드의 발행·중복 처리, 여러 세션 경로에서 같은 사건이 다르게 처리된다. 운영 전에는 결제·인증 문제를 먼저 다루고, 성능 개선은 Board 상세와 모바일 이미지 전송에서 실제 수치를 잡으면 우선순위가 가장 빨리 드러날 것으로 본다.
