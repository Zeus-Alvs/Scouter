# Phase 1 Plan: Monorepo, Database Schema & CI/CD (`01-monorepo-db-ci`)

## Scope & Assumptions
- **Node Package Manager:** `npm` workspaces (`npm 11.11.0`, `Node v24.14.1` installed locally; `pnpm` not installed).
- **Python Runtime:** Python `3.12.13` managed via `uv` (`0.12.3` installed locally).
- **Database Source of Truth:** Prisma (`apps/web/prisma/schema.prisma` + SQL migration `prisma/migrations/20261203000000_init/migration.sql`) targeting PostgreSQL/Supabase. `apps/worker` mirrors the exact tables via SQLAlchemy 2.0 ORM models (no competing migration tool).
- **Security Policy:** `.env.example` uses placeholder values only; `.gitignore` blocks all real `.env*` files.

## Execution Waves

### Wave 1 — Monorepo Root & Configuration
- Create root `package.json` (npm workspaces + unified `lint`, `format:check`, `typecheck`, `test`, `build`, `db:validate` scripts).
- Create `.gitignore`, `.prettierrc`, `.prettierignore`, `.env.example`, `README.md`.

### Wave 2 — `apps/web` (Next.js App Router + Prisma Schema & Migration)
- Scaffold `apps/web` (`package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `postcss.config.mjs`, `tailwind.config.ts`).
- Implement minimal App Router shell (`src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`), `src/app/api/health/route.ts`, `src/lib/db.ts`, and `src/lib/health.test.ts`.
- Create `apps/web/prisma/schema.prisma` with enums (`ResumeModuleType`, `JobStatus`) and tables:
  - `resume_modules` (`id`, `type`, `title`, `content_json`, `content_md`, `tags`, `is_active`, `sort_order`, timestamps)
  - `jobs` (`id`, `source`, `url` unique, `company`, `title`, `description`, `contact_email`, `match_score`, `status`, `metadata`, `scraped_at`, timestamps)
  - `applications` (`id`, `job_id` FK cascade, `selected_module_ids`, `email_subject`, `email_body`, `pdf_url`, `pdf_hash`, `sent_at`, `follow_up_at`, timestamps)
  - `ats_audits` (`id`, `resume_filename`, `resume_text`, `job_description`, `ats_score`, `missing_keywords`, `suggestions`, `created_at`)
- Create initial SQL migration `apps/web/prisma/migrations/20261203000000_init/migration.sql` and `migration_lock.toml`.

### Wave 3 — `apps/worker` (Python 3.12 + SQLAlchemy 2.0)
- Create `apps/worker/pyproject.toml` (`requires-python = ">=3.12"`, `sqlalchemy`, `psycopg[binary]`, `pydantic-settings`, `httpx`; dev: `ruff`, `mypy`, `pytest`, `bandit`).
- Create `apps/worker/src/jobpilot_worker/` (`__init__.py`, `config.py`, `models.py`, `scraper.py`).
- Create `apps/worker/tests/test_models.py`.

### Wave 4 — GitHub Actions Workflows
- `.github/workflows/ci.yml`:
  - `web` job: Prettier, ESLint, `tsc --noEmit`, Vitest, `prisma validate`, `next build`, `npm audit --audit-level=high`.
  - `worker` job: `ruff check`, `ruff format --check`, `mypy`, `pytest`, `bandit -r src`.
  - `security-secrets` job: `gitleaks/gitleaks-action@v2` (`fetch-depth: 0`).
- `.github/workflows/scraper-cron.yml`:
  - `schedule` (`0 */4 * * *`) + `workflow_dispatch` (`dry_run` input), concurrency guard, runs `python -m jobpilot_worker.scraper`.

### Wave 5 — Local Verification Gate
- Install deps (`npm install`, `uv sync --python 3.12 --extra dev`).
- Run and verify exit code `0` for:
  - Web: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run db:validate`, `npm run test`, `npm run build`.
  - Worker: `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy src tests`, `uv run pytest`, `uv run bandit -r src -c pyproject.toml`.
