# User 계정 수정·삭제 정책 구현 계획

> **For agentic workers:** 구현은 비교·판단을 반영한 설계 문서를 기준으로 진행한다. 테스트 코드는 추가하지 않고 기존 테스트도 실행하지 않는다. 대신 Prisma 검증, 변경 파일 정적 검사 및 코드 경로 검토를 수행한다.

**Goal:** User 본인 계정 수정·탈퇴를 인증, 구매 권리, 작성 콘텐츠, 거래 기록 및 외부 저장소 정책에 맞게 구현한다.

**Architecture:** User 행은 Product 판매자와 구매 entitlement의 FK 무결성을 위해 익명 최소 상태로 유지한다. 재인증과 두 단계 경고, 로그인 ID 확인 뒤 탈퇴 신청을 받고 기본 7일 취소 유예를 둔다. 유예 중 일반 계정 활동은 차단하고 로그인은 취소만 허용한다. 현재 스케줄러는 연결하지 않으므로 만료 뒤 다시 로그인한 사용자에게 취소/최종 탈퇴를 마지막으로 선택하게 하고, 최종 탈퇴 버튼은 기존 정리 흐름을 즉시 실행한다. 만료 뒤에도 돌아오지 않은 계정은 `PENDING`에 남는다. 출시 전에 자동 처리 여부와 시점을 결정한다. 잔액 소멸은 사용자가 선택한 개발 정책 방향이며 실결제/상용화 전에 법률 검토한다. 판매 Product는 노출하되 신규 구매를 차단하고, 구매 버전은 유지한다. Board 이미지·Kakao unlink는 내구성 있는 상태와 재시도 경로를 사용한다.

**Tech Stack:** Next.js 14 App Router, TypeScript, Prisma 5 / PostgreSQL, JWT, Kakao REST API, AWS SQS/S3 기존 Board 삭제 경로, React Query.

**Spec:** docs/superpowers/specs/2026-11-23-user-account-edit-and-deletion-policy-design.md

## Global Constraints

- 현재 브랜치 feat/User에서 작업하고 새 브랜치 또는 worktree를 만들지 않는다.
- 테스트 코드를 추가하거나 기존 테스트를 실행하지 않는다.
- Product와 Board의 기존 일반 동작을 변경하지 않는다. 계정 탈퇴에 필요한 상태 전이와 인증 경계만 추가한다.
- Product 탈퇴 처리는 판매 중단이며, 구매자의 ProductVersion 권리와 파일을 삭제하지 않는다.
- Board 전체 삭제는 확인된 DELETE_PENDING/DELETE_FAILED 및 SQS/S3 정리 흐름을 따른다.
- 탈퇴 신청에서 코인 잔액의 소멸 가능성을 두 번 고지하고 두 번째 확인에서 로그인 ID 입력을 요구한다. 신청 후 7일 동안 잔액을 잠그며 취소하면 복구한다. 유예 종료 뒤 최종 탈퇴를 선택하면 잔액을 소멸시키는 것은 개발 정책 방향이며, 실결제 도입 전 법 적용성과 약관을 재검토한다.
- 탈퇴 신청 후 7일간 일반 계정 활동을 차단한다. 해당 계정으로 작성한 공개 콘텐츠는 보이며, 유예 계정 소유 Product는 신규 구매 불가 상태로 노출한다. 이 기간 로그인은 탈퇴 취소 또는 로그아웃만 허용한다. 유예 만료 후 로그인이 이뤄지면 마지막 선택 화면에서 탈퇴 취소 또는 최종 탈퇴를 고른다. 최종 탈퇴에는 복구 불가·잔액 소멸·상품 종료·게시글 및 댓글 처리 결과를 별도로 안내한다.
- 유예 중 Board 삭제, 프로필 익명화, PayDetail 분리, Kakao unlink 또는 S3/SQS 정리를 시작하지 않는다. 취소는 신청 직전 상태로 되돌리고, 신청 전 ACTIVE였던 상품·구매 파일 접근·잔액을 복구한다. 최종 정리 작업은 7일이 끝난 뒤 마지막 선택으로 탈퇴가 확정되면 즉시 시작한다.
- 탈퇴 결정 challenge는 10분짜리 전용 HttpOnly 쿠키로만 전달한다. 응답 JSON/sessionStorage에 토큰을 두지 않고, 발급 시 기존 access/refresh 쿠키를 지운다. 취소·최종 처리 API에서 Origin, JWT 목적, 서명, 현재 계정 상태를 확인한다.
- 계정 정보 수정 및 보너스 쿠폰의 최종 탈퇴 소멸은 사용자가 2026-11-25 확정했다. 코인·쿠폰은 유예 중 잠그고 취소 시 복구하며, 미취소 최종 처리 때 소멸한다.
- 보존 댓글의 작성자는 BoardChat/Product Chat 모두 최종 탈퇴 후 `[deleted] 사용자`로 표시하고 이름·아바타·프로필 링크를 제거한다.
- 2026-11-26 사용자가 실제 구현을 재개하고, 기존 인증·인가 구조를 유지하면서 계정 lifecycle에 필요한 좁은 상태 검사를 허용했다. JWT/세션 포맷 및 인증 수단은 유지하고 DB 계정 상태만 추가로 검사한다.
- 탈퇴 회원은 자기 구매를 더 내려받을 수 없지만 다른 구매자의 버전 권리는 유지한다. 본인 Board는 삭제하고 타인 글의 댓글은 익명 보존한다.
- 로그인 ID는 고정하고 재사용하지 않으며 이메일은 신규 주소 검증을 마친 뒤 수정할 수 있다.
- 법정 거래 기록과 정책상 보존을 구분하고, 법 적용성은 코드만으로 단정하지 않는다.

## Review Focus

- 탈퇴 취소 후 다시 신청하면 이전 탈퇴 결정 쿠키가 새 신청에 쓰이지 않는지 확인한다. 취소·최종 처리 트랜잭션에서 토큰과 DB의 신청 시각이 같은지 검사한다.

- 탈퇴 직후 기존 access token, refresh token, 카카오 로그인으로 계정 기능을 다시 사용할 수 없는지 확인한다.
- User를 물리 삭제해 ProductEntitlement 또는 ProductVersion 관계를 cascade 삭제하지 않는지 확인한다.
- SQS 발행 및 S3 처리 실패 뒤에도 Board 객체 키와 재시도 상태를 잃지 않는지 확인한다.
- 거래 증빙을 보존하더라도 공개 프로필 API가 이메일·코인·인증 자격을 노출하지 않는지 확인한다.
- 외부 Kakao unlink 호출 실패가 사용자를 다시 활성화하거나 provider 토큰을 조용히 버리지 않는지 확인한다.

## 파일 구조 후보

- 수정: prisma/schema.prisma 및 `20261123150000_user_account_lifecycle` migration. 계정 상태, Kakao 재시도, PayDetail의 탈퇴 계정 분리와 기간 처리 근거를 둔다.
- 생성: src/libs/server/userAccount.ts. 계정 상태 전이, login ID HMAC 예약, 결제기록 분리, Board 삭제 전달, Kakao unlink 재시도를 관리한다.
- 수정: src/libs/server/auth.ts, userAccount.ts 및 인증 API. 공통 JWT 검사는 DB를 조회하지 않으며, 즉시 차단이 필요한 API와 refresh에서만 계정 상태와 세션 버전을 확인한다.
- 수정: src/app/api/user/route.ts와 src/app/api/user/[userId]/route.ts. 공개·자기 자신 조회의 응답 필드를 제한하고 PUT/DELETE API를 연결한다.
- 수정: src/app/api/authlogin/route.ts, src/app/api/oauth/kakao/route.ts, src/app/api/user/restore/route.ts. 비활성 계정 인증과 카카오 재인증/연결 해제를 적용한다.
- 수정: src/app/api/board/route.ts, src/app/api/board/[boardId]/route.ts, 댓글 및 Product 목록·구매 API. 탈퇴 계정 숨김, Board 삭제, 댓글 정책, 보존 구매 권리를 적용한다.
- 생성: src/app/api/user/email-change 및 이메일 확인 화면. 30분 해시 토큰 인증 후에만 주소를 교체한다.
- 생성: src/app/api/cron/user-deletions/route.ts. Kakao unlink 재시도와 만료 이메일 변경 요청을 정리한다. Board는 기존 board-deletions cron을 사용한다.
- 수정: src/app/profile/settings/page.tsx 및 src/app/profile/settings/security/leave/\_component/withdrawal.tsx. 이름·이메일 수정, 재인증, 탈퇴 영향 고지를 연결한다. 현재 Kakao CDN 이미지용 미구현 파일 입력은 제거한다.
- 수정: docs/superpowers/specs/2026-11-23-user-account-edit-and-deletion-policy-design.md 및 본 계획, 진행 기록. 실제 결정과 정적 확인 결과를 기록한다.

## 작업

### Task 1: 대표 서비스 비교와 정책 선택 기록

**파일:** 정책 문서, 본 계획, SDD 진행 기록

- [x] Etsy, Steam, Reddit, GitHub, Google의 공식 계정 삭제·구매 접근·잔액·콘텐츠·식별자 규칙을 비교했다.
- [x] 구매자의 탈퇴 후 본인 접근 종료와 다른 구매자의 버전 권리 유지 범위를 기록했다.
- [x] 코인 잔액 소멸의 두 단계 경고·로그인 ID 확인·7일 취소 유예 흐름을 사용자와 정했다. 법률 적용성은 실결제 도입 전 검토 항목으로 남겼다.
- [x] Board/타인 댓글 정책을 논의하고 결정된 범위를 반영했다.
- [x] 비가역 탈퇴 및 S3/Kakao 실패 복구 원칙을 spec에 기록했다.

**완료 기준:** 각 데이터 종류에 처리 결정과 구현 기준이 있다. EFTA/전자상거래법 적용성은 법률 검토 항목으로 분리한다.

### Task 2: 계정 상태 및 보존 스키마

**파일:** prisma/schema.prisma, prisma/migrations/<timestamp>\_user_account_lifecycle/migration.sql

- [x] deletedAt을 추가하고 기존 delete 플래그를 유지한다. User를 물리 삭제하지 않는다.
- [x] 7일 유예를 표현할 탈퇴 신청/만료 상태와 취소 복원에 필요한 잔액·상품 스냅샷을 추가한다. 신청과 완료 상태를 구분한다.
- [x] Product/Entitlement FK는 변경하지 않는다. PayDetail.userId만 nullable/SET NULL로 바꿔 보존 증빙을 User와 분리한다.
- [x] Kakao unlink 최소 provider id/status/시도 횟수/오류를 저장하고 provider token을 복사하지 않는다.
- [x] 즉시 차단이 필요한 API와 refresh에서 User 상태·세션 버전을 확인한다. 공통 JWT 검사와 일반 읽기에 별도 사용자 조회를 추가하지 않는다.
- [x] PayDetail.createdAt은 nullable. 신규 거래에만 현재 시각을 쓰고 기존 기록에 날짜를 소급하지 않는다.
- [x] SQL migration을 작성했다. Prisma validation 및 FK/static 확인은 Task 7에서 수행한다.

### Task 3: 계정 수정 API와 설정 화면

**파일:** src/libs/server/userAccount.ts, src/app/api/user/route.ts, src/app/api/user/[userId]/route.ts, src/app/profile/settings/page.tsx, 사용자 이미지 업로드 관련 파일

- [x] 공개 `/api/user/[userId]` 및 Product 작성자 응답에서 이메일을 제외한다. 본인 GET만 이메일·잔액·쿠폰과 연결 상태를 반환한다.
- [x] 인증 사용자 ID 기준으로 이름을 수정하는 PUT API를 제공한다.
- [x] 새 이메일 인증 요청·확인 API를 연결해 검증 전에 주소가 바뀌지 않게 한다.
- [x] 서비스 소유 User avatar S3 객체는 없고 User.image는 Kakao CDN URL이므로 앱 이미지 업로드를 지원하지 않는 정책으로 설정 UI를 정리한다.
- [x] 설정 UI의 이름 저장과 이메일 인증 요청을 구현한다.
- [x] 변경 파일의 응답/권한 경로와 TypeScript 정적 진단을 검토했다. ESLint는 저장소 기존 unused import/any 등의 진단이 남아 통과하지 않았다.

### Task 4: 재인증 및 모든 세션·API 차단

**파일:** src/libs/server/auth.ts, src/app/api/\_lib/tokenService.ts, login/OAuth/refresh/logout 라우트와 checkAuth 호출 API

- [x] 로컬/Kakao 로그인과 refresh에서 DB User 상태를 확인한다. `checkAuth`는 JWT만 확인하고, 계정 정보·설정, 게시글·상품·댓글 쓰기, 결제·구매·다운로드 경로에서 현재 상태를 확인한다.
- [x] 체크된 보호 route에서 비활성 User 토큰을 거절한다. 메모리 sessionDB는 탈퇴 차단의 근거가 아니다.
- [x] 로컬 비밀번호 bcrypt 재확인과 signed state + Kakao prompt=login + provider ID 대조를 구현한다.
- [x] Kakao unlink는 7일 취소 기간 뒤 Admin key cron에서 시도하고 실패 시 재시도한다. 제한 기간 취소를 위해 provider token은 저장하지 않는다.
- [x] 탈퇴 신청에서 쿠키를 지우고 취소 성공에서 새 access/refresh 쿠키를 발급한다.
- [x] 유예 중 기존 토큰/API를 거부하고 제한 challenge 로그인에서 취소만 허용한다.
- [x] 취소 API는 로그인 challenge와 현재 계정 상태를 확인해 계정·잔액을 복구한다. 유예 만료 뒤 로그인한 경우에도 최종 선택 화면에서 취소할 수 있고, 유예 중 상품은 변경되지 않아 상태가 보존된다.
- [x] 취소/최종 탈퇴용 challenge를 전용 HttpOnly 쿠키로 전달하고 JSON 및 브라우저 저장소 노출을 없앤다. 변경 API는 same-origin Origin을 확인하고 challenge 쿠키를 완료/이탈 시 삭제한다.
- [x] 로그인·refresh·권한 흐름의 TypeScript 출력 및 읽기 전용 정적 검토를 수행했다. 테스트는 추가/실행하지 않았다.

### Task 5: 탈퇴 데이터 전이 및 비동기 정리

**파일:** src/libs/server/userDeletion.ts, 탈퇴 API, Board 및 Product 읽기/댓글 API, 기존 SQS/cleanup 연동

- [x] 탈퇴 요청과 7일 유예 상태를 영속화하고, 이 단계에서는 되돌릴 수 없는 Board·인증·결제·S3 처리를 실행하지 않는다.
- [x] 7일 취소 시 계정·잔액·구매 파일 접근을 복원한다. 상품은 유예 중 변경하지 않으므로 판매 상태가 유지된다.
- [x] 7일 종료 후 tombstone, 인증 자격 제거, login ID HMAC 예약, 판매 중단, 결제증빙 분리 및 Board DELETE_PENDING 전이를 수행한다.
- [x] 타인의 BoardChat/Product Chat 내용은 유지하고 최종 탈퇴 작성자 표시를 `[deleted] 사용자`로 익명화한다.
- [x] ProductVersion, ProductEntitlement와 S3 구매 파일은 보존하고 탈퇴 본인의 인증 기반 접근을 차단한다.
- [x] 최종 탈퇴에서 기존 Board deletion helper/SQS 경로를 호출하고 기존 cron 재시도를 사용한다.
- [x] 유예 중 공개 콘텐츠는 유지하고 탈퇴 신청 판매자의 신규 Pro 구매를 안내와 함께 차단한다.
- [x] 유예 취소 때 상품을 일괄 재활성화하지 않는다. 유예 중 판매 상태를 변경하지 않아 신청 전 상태를 유지한다.
- [x] 만료 처리에 row lock과 idempotent status transition, 시도 횟수 및 오류 기록을 사용한다.
- [x] 만료 경계는 신청 시각 + 7일이며 이후 취소를 거절한다.
- [x] 댓글 익명화와 Board cascade는 최종 탈퇴 때만 적용한다.
- [x] 최근 5년 및 날짜 미상 PayDetail은 FK를 분리 보존하고, 5년 초과 날짜 확인 기록은 제거한다.
- [x] Kakao/Board 외부 작업은 만료 뒤 실행하고 실패해도 계정을 복구하지 않고 재시도한다.

### Task 6: 탈퇴 UI와 정책 고지

**파일:** src/app/profile/settings/security/leave/\_component/withdrawal.tsx 및 관련 설정 컴포넌트, 번역/메시지 자료

- [x] 게시물 삭제/보존의 모순된 안내를 실제 Board·댓글 정책으로 교체한다.
- [x] 구매 접근 종료, 다른 구매자 권리, 잔액·쿠폰, Board·댓글, 거래 증빙과 최종 탈퇴 비복구를 2단계로 고지한다.
- [x] 로컬 비밀번호 또는 Kakao 재인증 뒤 동의와 login ID 입력을 검증한다.
- [x] 탈퇴 대기 화면과 취소 전용 로그인/취소 API를 연결한다.
- [x] 공개 콘텐츠를 유지하고 상품 상세 및 구매 API에서 탈퇴 판매자 구매를 차단한다.
- [x] 코인/쿠폰 소멸을 표시하고 취소에서 snapshot 잔액을 복구한다.
- [x] 이름·이메일 변경, login ID 고정, Kakao ID 분리, Kakao 사진 편집 제외를 UI/API에 반영한다.
- [x] Kakao 작업 실패는 UserDeletionJob, Board 정리 실패는 기존 Board 상태/cron에 기록하고 만료 전에는 정리를 보내지 않는다.

### Task 7: 정적 확인과 기록 갱신

**파일:** 변경 파일 및 3개 정책/계획/진행 문서

- [x] 테스트 코드를 추가하거나 테스트를 실행하지 않았다.
- [x] 7일 경계와 최종 정리/재시도 상태 전이를 정적으로 검토했다.
- [x] `git diff --check`, `prisma validate`, Client 생성 및 TypeScript 변경 경로를 확인했다. 전체 TypeScript 진단은 기존 오류가 남아 종료 코드 2다.
- [x] User 물리 삭제, 구매 entitlement/S3 객체 삭제, 미인증 댓글 권한 변경, S3 key 유실 경로가 없음을 검토했다.
- [x] 미적용 migration 및 CRON/HMAC/Kakao/SQS 운영 설정을 진행 기록에 남겼다.
- [x] spec·plan·progress의 상태를 갱신했다.

## 제외 및 운영 경계

2026-12-01 사용자 수동 확인을 기준으로 현재 합의한 User 기능의 구현과 검증을 완료했다. 확인 결과와 출시 전 운영 항목은 [진행 기록](../../../.superpowers/sdd/2026-11-23-user-account-edit-and-deletion-policy/progress.md)에 정리했다.

- Product 자체의 일반 편집/판매 중단 동작과 Board 일반 편집/삭제 동작은 변경하지 않는다.
- AWS S3/SQS, Kakao 앱 설정, 데이터베이스 migration은 이 저장소 정적 코드 확인만으로 운영 환경에 적용되었다고 간주하지 않는다.
- 소비자 거래 보존 범위의 법적 분류는 사업자 역할 및 이용약관·개인정보처리방침과 함께 검토한다.
