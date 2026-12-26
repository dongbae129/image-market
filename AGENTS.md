<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## 인증 작업 요청

사용자가 “A1 작업 진행해”처럼 A1~A8 또는 인증 QA 작업을 요청하면 [docs/AUTH_HANDOFF.md](docs/AUTH_HANDOFF.md)의 ‘새 세션에서 시작하기’와 ‘토큰 절약 원칙’을 먼저 읽는다. 지정한 ID의 브랜치 생성, 구현, 검증, 문서 업데이트, 한국어 결과 보고까지 진행한다. 커밋·푸시·PR·병합은 사용자가 직접 한다.
