# 프로필 이미지 관리 구현 계획

> 테스트 코드는 추가하지 않고 기존 테스트도 실행하지 않는다. 사용자가 승인한 프로필 정책과 기존 S3/SQS 이미지 파이프라인에 한정해 구현한다.

**Goal:** 로컬/SNS 계정에 기본 아바타와 프로필 사진 업로드·초기화 기능을 제공한다.

**Architecture:** 계정의 공개 이미지는 하나이며 source 상태를 `AUTO`, `CUSTOM`, `DEFAULT`로 구분한다. AUTO는 Kakao 사진을 따르며 SNS 연결이 없으면 정적 기본 아바타로 보인다. 기존 이미지 처리 Lambda에 `PROCESS_PROFILE_IMAGE` SQS 작업을 추가해 임시 원본을 256×256 WebP 하나로 변환한다. UserAvatarJob으로 비동기 업로드 진행·재시도를 기록하고 기존 StorageCleanupJob/Lambda로 교체된 프로필 객체를 정리한다.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, AWS S3 presigned POST, SQS, 기존 Sharp 이미지 Lambda.

**Spec:** docs/superpowers/specs/2026-11-30-profile-image-management-design.md

## Global Constraints

- 로컬 로그인만 있는 계정은 서비스 기본 아바타로 시작한다.
- `AUTO` 계정은 카카오 사진을 표시하고, 직접 업로드한 사진은 모든 로그인 방식에서 공개 사진으로 유지한다. 로컬 계정이 나중에 Kakao를 연결하면 AUTO일 때만 Kakao 사진으로 전환한다.
- 기본 이미지로 변경하면 카카오 사진으로 복원하지 않고 서비스 기본 아바타로 전환한다.
- 업로드 결과는 256×256 픽셀 정사각형 WebP 하나로 생성하고 원본은 임시 처리 후 보관하지 않는다.
- 기존 Product/Board 변환·삭제 메시지의 계약과 동작을 바꾸지 않는다.
- 기존 브랜치에서만 작업한다. 테스트는 추가하거나 실행하지 않는다.

## Review Focus

- 사용자가 타인의 업로드 ticket이나 job ID를 사용해 이미지를 바꾸거나 삭제할 수 없어야 한다.
- 오래된 SQS 메시지가 더 최근의 사진 요청을 덮어쓰지 않아야 한다.
- S3 업로드 뒤 처리 실패 시 기존 사진은 계속 보이고 임시·부분 생성 객체는 재시도/정리 가능해야 한다.
- 카카오 재로그인은 `CUSTOM` 또는 `DEFAULT` 사진을 덮어쓰지 않아야 한다.
- 기본 이미지 전환과 계정 최종 탈퇴에서 기존 사용자 S3 이미지를 잃어버리지 않고 정리해야 한다.

## 파일 구조

- 수정: `prisma/schema.prisma`, 새 `20261130120000_profile_image_management` migration. User의 image source/key/revision 및 비동기 UserAvatarJob 상태를 저장한다.
- 수정: `src/app/api/user/route.ts`와 신규 `src/app/api/user/avatar/route.ts`, `src/app/api/user/avatar/[jobId]/route.ts`. 현재 계정 기준 ticket 발급, 이미지 job enqueue/status, 기본 이미지 초기화를 제공한다.
- 수정: `src/libs/server/storageCleanup.ts`, `src/libs/server/userDeletionFinalization.ts`. 프로필 객체 키 정리를 기존 cleanup outbox에 연결한다. `POST /api/cron/storage-cleanups`에서 프로필 작업을 수동 재전송한다.
- 수정: `src/app/profile/settings/page.tsx`, 공개 프로필의 기본 아바타 렌더링. 업로드·진행 상태·기본 이미지 초기화 UI를 연결한다.
- 수정: Kakao OAuth 로그인 및 social link route. `AUTO` source일 때만 제공자 사진을 갱신한다.
- 수정: `.superpowers/sdd/2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs` 및 DLQ handler. 프로필 전용 SQS 분기, 단일 정사각형 출력, 상태 전이, 실패 cleanup만 추가한다.
- 생성: `public/localimages/default-avatar.svg` 및 `.superpowers/sdd/2026-11-30-profile-image-management/progress.md`.

## 작업

### Task 1: 이미지 상태와 업로드 작업 영속화

- [x] User에 `avatarSource`, `profileImageKey`, `avatarRevision` 필드를 추가한다. 기본 source는 `AUTO`이며 기존 제공자 URL은 유지한다. 활성 계정의 빈 사진에는 정적 기본 이미지를 채운다.
- [x] UserAvatarJob 모델에 사용자, revision, temp/output/prior key, 상태, 시도 횟수와 오류를 저장한다. SQS 중복 전달에서 완료된 job은 멱등 처리한다.
- [x] SQL migration을 작성하고 schema 기준만 정적으로 검토한다. DB에는 적용하지 않는다.

### Task 2: 안전한 ticket·job API 및 S3 cleanup 연동

- [x] 활성 인증 User만 presigned upload ticket을 발급받는다. key는 서버 생성 UUID이며 content type은 JPEG/PNG/WebP/AVIF, 파일 크기는 최대 1 MiB로 제한한다.
- [x] 완료 API에서 job의 소유자와 revision을 확인하고 QUEUED 상태를 기록한 뒤 `{ operation: 'PROCESS_PROFILE_IMAGE', jobId }`를 SQS에 발행한다. 발행에 실패하면 PENDING으로 돌리고 소유자가 다시 전송할 수 있게 한다.
- [x] 현재 사용자만 job 상태를 조회하도록 제한한다.
- [x] cleanup payload에 검증된 정확한 `profile/256x/<uuid>.webp` object key를 추가해 교체·초기화·최종 탈퇴 후 기존 프로필 파일을 삭제한다. 기존 base/temporary key 처리는 그대로 유지한다.

### Task 3: 기존 Lambda에 프로필 처리 전용 분기

- [x] `PROCESS_PROFILE_IMAGE` handler는 job 상태/revision과 user status를 확인하고 `temp/` 파일을 검사한다.
- [x] Sharp로 가운데 기준 `fit: cover` 256×256 WebP를 만들고 `profile/256x/<uuid>.webp`에 한 객체만 저장한다. 완료 시 User.image를 기존 CloudFront 도메인의 URL로, profileImageKey/source를 CUSTOM으로 갱신하고 해당 temp와 prior profile key를 정리한다. 새 URL에서 사용하는 도메인은 기존 코드의 `https://d18ktmttqdka9f.cloudfront.net`과 일치시킨다.
- [x] revision 불일치 또는 탈퇴 계정이면 User를 덮어쓰지 않고 결과/temp를 정리한다. 재전달은 성공 상태를 확인해 멱등 처리한다.
- [x] DLQ handler는 실패 job만 FAILED로 기록하고 temp/partial output을 지운다. 기존 PRODUCT/BOARD 경로는 건드리지 않는다.

### Task 4: OAuth·설정 UI·기본 아바타

- [x] 새 로컬 계정은 AUTO와 `/localimages/default-avatar.svg` fallback으로 시작한다. Kakao 생성/연결은 AUTO일 때 Kakao URL을 저장한다. CUSTOM/DEFAULT 상태는 덮어쓰지 않는다.
- [x] 설정 페이지에 이미지 업로드·미리보기·처리 상태·기본 이미지로 변경 버튼을 제공한다. 기본 변경은 DEFAULT 상태로 만들고 이전 profile key를 cleanup outbox에 넣는다.
- [x] 공개 프로필과 댓글/상품 사용자 정보에 공통 기본 아바타를 사용한다. DB의 Kakao URL 및 custom CDN URL은 계속 직접 표시한다.
- [x] 계정 최종 탈퇴 시 기존 custom profile key를 cleanup job에 넣고 User image를 기본 식별 불가 값으로 전환한다.

### Task 5: 문서 갱신과 정적 검토

- [x] 설계/계획/progress를 실제 SQS contract, URL 설정, migration 및 수동 AWS 배포 순서와 일치시킨다.
- [x] 테스트 추가·실행 없이 변경 코드, key 검증, 상태 경합, migration SQL, 기존 Product/Board Lambda 분기의 보존을 정적으로 확인한다.
- [x] `git diff --check`를 실행한다.
