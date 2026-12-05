# Phase 5 Plan: Search Preferences, Pre-filter, BR Scrapers, Gmail Alerts & Observability (`05-preferences-br-scrapers-observability`)

## Scope & Decisions
- **Database (`search_preferences` + `scraper_runs`):**
  - Canonical Prisma schema + SQL migration `20261204010000_add_preferences_and_scraper_runs`, mirrored in SQLAlchemy 2.0 (`apps/worker/src/jobpilot_worker/models.py`).
- **Deterministic Pre-filter (`apps/worker/src/jobpilot_worker/prefilter.py`):**
  - Evaluates Blacklist terms, accepted seniorities (`intern`, `junior`, `mid`, `senior`), work models (`remote`, `hybrid`, `onsite`), and accepted cities BEFORE calling AI curation (saves tokens).
  - Stage 2 `POST /api/curation` receives `searchPreferences` alongside `resume_modules` to compute `match_score`.
- **Direct Scrapers (`apps/worker/src/jobpilot_worker/scrapers/`):**
  - Full per-source error isolation + URL/hash deduplication:
    1. `gupy_scraper.py`: Gupy public portal API (`portal.api.gupy.io/api/v1/jobs`) driven by `search_preferences` keywords & work models.
    2. `vagascom_scraper.py`: `httpx` + `BeautifulSoup` with realistic headers and polite delay.
    3. `github_scraper.py`: Open issues from the last 7 days (`since` param) across `backend-br/vagas`, `frontendbr/vagas`, `react-brasil/vagas`, `soujava/vagas-java`, `androiddevbr/vagas`.
    4. `tech_boards_scraper.py`: Lightweight `ProgramathorScraper`, `RemotarScraper`, `RemoteOkScraper`.
    5. `gmail_alerts_scraper.py`: Stdlib `imaplib.IMAP4_SSL` reading `UNSEEN` emails in configurable label (`JobPilot/Alertas`), modular HTML parsers for LinkedIn, Indeed, InfoJobs & Glassdoor, marks processed emails as `\Seen`.
- **Observability & Frontend (`/settings`):**
  - Every scraper execution writes a row to `scraper_runs` (`source`, `status`, `found_count`, `filtered_out_count`, `sent_to_ai_count`, `persisted_count`, `error_message`, `started_at`, `finished_at`).
  - Settings screen adds "Preferências de Busca e Pré-filtro" form + real-data `scraper_runs` observability table.

## Execution Waves

### Wave 1 — Schema, Migration & Dependencies
- Add `SearchPreference` and `ScraperRun` to `apps/web/prisma/schema.prisma`, create SQL migration, mirror in `apps/worker/src/jobpilot_worker/models.py`.
- Add `beautifulsoup4` + `types-beautifulsoup4` to `apps/worker/pyproject.toml`; update `.env.example` & `.github/workflows/scraper-cron.yml`.

### Wave 2 — Deterministic Pre-filter & AI Curation Context
- Implement `apps/worker/src/jobpilot_worker/prefilter.py`.
- Update `apps/web/src/lib/ai/curation.ts` and `POST /api/curation` to accept/load `searchPreferences` and pass to AI prompt.

### Wave 3 — Direct Scrapers & Gmail Alerts Connector
- Implement `gupy_scraper.py`, `vagascom_scraper.py`, `github_scraper.py` (7-day window + 5 BR repos), `tech_boards_scraper.py` (Programathor, Remotar, RemoteOK), `gmail_alerts_scraper.py` (IMAP + LinkedIn/Indeed/InfoJobs/Glassdoor parsers).
- Update `sources.json`, `config.py`, and `pipeline.py` (error isolation, pre-filter execution, `scraper_runs` persistence).

### Wave 4 — Settings API & Frontend UI (`/settings`)
- Update `GET/PATCH /api/settings` to read/write `search_preferences` and return latest `scraper_runs`.
- Update `apps/web/src/app/settings/page.tsx` with "Preferências de Busca e Pré-filtro" form and "Histórico de Execuções do Scraper" observability table (Swiss UI, accessible, zero fake data).

### Wave 5 — Unit Tests & Full CI Verification
- Worker tests: `test_prefilter.py`, `test_connectors.py`.
- Run full verification for both `apps/worker` (`ruff`, `mypy`, `pytest`, `bandit`) and `apps/web` (`format:check`, `db:validate`, `lint`, `typecheck`, `test`, `build`, `npm audit`).
