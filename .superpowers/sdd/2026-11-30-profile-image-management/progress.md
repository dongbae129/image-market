# Progress — Profile Image Management

## Scope

- Implement the approved design in `docs/superpowers/specs/2026-11-30-profile-image-management-design.md` on the current branch.
- Keep edits limited to avatar schema/API/UI/OAuth/S3-Lambda flow and these planning documents.
- Do not add or run tests, per the user's established instruction. Use read-only/static checks only.

## Decisions

- Local-only accounts start with the service default avatar. Kakao-linked accounts use Kakao's current photo until a custom upload or default reset.
- One account has one public avatar. A custom upload persists across login methods; reset selects the service default, never Kakao's previous photo.
- Generate one centered square 256×256 WebP variant, without retaining the original.
- Extend the existing image-processing Lambda with a profile-specific operation; preserve existing Product/Board operations.

## Tasks

- [x] Add avatar source/key/revision and durable image-processing job schema plus SQL migration.
- [x] Add owner-checked upload ticket, processing dispatch/status, and default reset APIs; connect exact-key cleanup.
- [x] Add idempotent profile processing and failure handling to existing Lambda/DLQ sources.
- [x] Add shared default SVG and settings UI; preserve the user's choice on Kakao login or linking.
- [x] Add profile S3 cleanup to final account deletion and document deployment.
- [x] Review statically without adding or running tests.

## Initial State

- `User.image` currently stores Kakao remote URLs; local accounts may have `null` images.
- Profile and settings screens use different placeholders; an existing 20×20 user icon is at `public/localimages/emptyuser3.png`.
- Existing Lambda patch supports PRODUCT/BOARD processing and DELETE_ASSETS. Existing `StorageCleanupJob` only accepts base and temporary image keys.
- The workspace already contains unrelated account-lifecycle and product/board modifications. Preserve them; do not reset or stage/commit unrelated files.

## Implementation notes

- AUTO acts as the default for newly registered users. It can adopt the Kakao photo after linking. An explicit default selection and a successful custom upload are persisted separately.
- Link confirmation uses a signed five-minute OAuth proof and the current password of the existing local account. Kakao sign-in resolves a linked user by the provider ID.
- The Lambda commits the photo, job state, and cleanup work together through a service-role-only PostgreSQL function. The previous image remains visible during processing. Queue redelivery checks the job state before applying changes.
- The [deployment instructions](./deploy.md) record the migration, existing Lambda updates, and storage settings required to enable the feature.

## Static checks

- 2026-12-01 사용자 수동 확인에서 프로필 사진 변경과 교체·기본 이미지 전환·최종 탈퇴 후 이전 S3 사진 정리를 확인했다. 운영 환경의 임시 파일 만료 규칙과 실패 재시도는 배포 시 확인한다.

- Prisma schema validation, both Lambda syntax checks, and `git diff --check` passed.
- The TypeScript check still exits with code 2 on diagnostics outside the avatar change paths. No diagnostics were emitted in the checked change paths.
- Prisma Client generation wrote type declarations before failing to replace the Windows engine DLL with `EPERM`. Regenerate after releasing the lock. No database migration or AWS deployment was run.
