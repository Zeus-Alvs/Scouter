# Phase 3 Plan: Scrapers, Telegram Bot & Email Dispatch (`03-scrapers-telegram-email`)

## Scope & Decisions
- **Worker Scrapers (`apps/worker`):**
  - `sources.json` for configurable GitHub repos (`backend-br/vagas`, `frontendbr/vagas`) and RSS/Atom feeds.
  - `BaseScraper` ABC + `RawJob` with URL and `content_hash` (`sha256`) deduplication against PostgreSQL `jobs`.
  - `defusedxml` for safe RSS/Atom parsing (Bandit-clean, avoids B314).
  - Pipeline calls Stage 2 curation (`POST ${APP_BASE_URL}/api/curation` with `X-Worker-Secret`), persists `Job` + draft `Application`, and sends Telegram notification with inline buttons when `match_score >= 75`.
- **Email Dispatch (`apps/web`):**
  - `nodemailer` SMTP transport (works with Gmail App Password, Google Workspace, Resend SMTP, etc.) behind injectable `EmailTransport` interface.
  - Hard safety guards: configurable daily cap (`EMAIL_DAILY_LIMIT=15`) + duplicate recipient/company block.
  - Attaches modular ATS PDF buffer, marks job `sent`, sets `applications.sentAt` and `followUpAt = +7 days`.
- **Telegram Webhook (`apps/web/src/app/api/telegram/route.ts`):**
  - Constant-time `X-Telegram-Bot-Api-Secret-Token` validation + strict owner `TELEGRAM_ALLOWED_CHAT_ID` check.
  - Manual input flow (URL with SSRF guard or pasted job text): runs AI curation, saves to Kanban, replies with match summary + PDF via `sendDocument` + inline buttons if email detected.
  - Human-in-the-loop callbacks: `approve:<jobId>` (runs guarded email send), `discard:<jobId>` (marks `discarded`), and deep link `Ver/Editar no Site` (`${APP_BASE_URL}/jobs/<jobId>`).

## Execution Waves

### Wave 1 — Dependencies & Env Template
- Add `nodemailer` + `@types/nodemailer` to `apps/web/package.json`; add `defusedxml` + `types-defusedxml` to `apps/worker/pyproject.toml`.
- Update `.env.example` with SMTP settings, `EMAIL_DAILY_LIMIT`, `GITHUB_TOKEN`, `MATCH_NOTIFY_THRESHOLD`, `RESUME_PROFILE_*` defaults.
- Verify `npm audit --audit-level=high` = 0 and `uv sync`.

### Wave 2 — Worker Scrapers & Pipeline (`apps/worker`)
- `apps/worker/sources.json`
- `apps/worker/src/jobpilot_worker/scrapers/{__init__.py,base.py,github_issues.py,rss.py}`
- `apps/worker/src/jobpilot_worker/telegram.py` (Telegram notification sender for `match_score >= 75`)
- `apps/worker/src/jobpilot_worker/pipeline.py` (deduplication, curation API call, DB persistence, threshold notification) + wire into `scraper.py` and `config.py`.

### Wave 3 — Email Dispatch Service with Safety Guards (`apps/web`)
- `apps/web/src/lib/email/mailer.ts` (`EmailTransport`, `SmtpEmailTransport`, `checkEmailSendGuards`, `sendApplicationEmail`).
- `apps/web/src/app/api/applications/[id]/send/route.ts` (`POST /api/applications/:id/send`).

### Wave 4 — Telegram Bot Webhook (`apps/web`)
- `apps/web/src/lib/telegram/security.ts` (constant-time secret token + owner `chat_id` + SSRF URL guard).
- `apps/web/src/lib/telegram/client.ts` (`sendMessage`, `sendDocument`, `answerCallbackQuery`).
- `apps/web/src/lib/telegram/handler.ts` (manual link/text flow + inline `approve`/`discard` callbacks).
- `apps/web/src/app/api/telegram/route.ts` (`POST /api/telegram`).

### Wave 5 — Unit Tests & Full Local Verification
- Worker tests: `apps/worker/tests/test_scrapers.py` (GitHub Issues, RSS/Atom, dedup, threshold notification).
- Web tests: `apps/web/src/lib/email/mailer.test.ts` (daily cap, duplicate block, send + `+7d` follow-up) & `apps/web/src/lib/telegram/handler.test.ts` (auth/chat_id guard, manual flow + PDF, callbacks).
- Run full CI parity locally for both `apps/web` and `apps/worker` (all exit 0).
