# 프로필 사진 배포

1. 앱과 Lambda가 공유하는 Supabase DB에 `20261130120000_profile_image_management`까지 마이그레이션을 적용한다. 앱 빌드에서 Prisma Client를 다시 생성한다.
2. 기존 이미지 처리 Lambda와 DLQ Lambda를 각각 [main 코드](../2026-11-17-board-edit-and-deletion-policy/lambda-main-updated.mjs), [DLQ 코드](../2026-11-17-board-edit-and-deletion-policy/lambda-dlq-updated.mjs)로 갱신한다. 기존 SQS 연결과 이벤트 소스 설정을 사용한다. main Lambda의 AWS SDK는 S3 조건부 PutObject의 `IfNoneMatch`를 지원해야 한다.
3. 기존 S3 버킷과 CloudFront에서 `profile/256x/*` 읽기 경로가 제공되는지 확인한다. CDN을 변경하는 환경에서는 main Lambda의 `PROFILE_IMAGE_CDN_URL`에 HTTPS origin을 넣는다. 앱 역할은 `temp/profile-*`에 업로드 서명과 객체 확인 권한, Lambda 역할은 해당 임시 객체 읽기·삭제 및 `profile/256x/*` 쓰기·삭제 권한이 필요하다. 기존 S3 CORS의 POST 허용 origin에 앱 도메인이 있어야 한다.
4. S3에 `temp/profile-` 접두사의 1일 만료 규칙을 적용한다. 사용자가 업로드만 하고 완료 요청을 보내지 않거나 티켓 만료 직전에 업로드한 파일에 이 규칙이 적용된다. 버전 관리 버킷에서는 비현재 버전 정리도 포함한다. CloudFront의 캐시는 S3 삭제 후 TTL 동안 남을 수 있다.
5. 웹 앱을 배포한다. 기본 아바타는 앱의 `/localimages/default-avatar.svg`에서 제공된다.

웹 앱은 `{ operation: 'PROCESS_PROFILE_IMAGE', jobId }`를 기존 SQS에 보낸다. Lambda는 DB에서 해당 작업의 경로를 조회하고 변환 결과를 공개 사진으로 반영한다. 교체·초기화·최종 탈퇴에서 정리 실패가 남으면 `POST /api/cron/storage-cleanups`에 기존 `CRON_SECRET`을 Bearer 헤더로 전달해 프로필 정리 작업을 수동 재전송한다. 이 경로는 회원 탈퇴나 Board 삭제를 실행하지 않는다.
