# JobPilot — Roadmap

## Milestone 1: Foundation & Core Pipeline

- [x] **Phase 1: Monorepo, Database Schema & CI/CD** (`01-monorepo-db-ci`)
  - Monorepo config (`package.json`, `pyproject.toml`, `.env.example`, `README.md`)
  - PostgreSQL schema & initial SQL migrations (`resume_modules`, `jobs`, `applications`, `ats_audits`)
  - GitHub Actions (`ci.yml`, `scraper-cron.yml`)
  - Local build, lint, typecheck, test & security verification
- [x] **Phase 2: Modular Resume Curation, ATS PDF Generator & ATS Audit Engine** (`02-modular-resume-ats-engine`)
  - AI provider abstraction (OpenAI/Gemini) + structured JSON modular curation
  - 100% ATS-friendly single-column HTML template + PDF buffer generator
  - Manual resume ATS audit engine (PDF text extraction + deterministic rules + AI semantic analysis)
  - Unit tests covering AI JSON parser, deterministic ATS rules & PDF generation
- [x] **Phase 3: Scrapers, Telegram Bot & Email Dispatch** (`03-scrapers-telegram-email`)
  - Base scraper interface, URL/hash deduplication, GitHub Issues & RSS (`sources.json`) connectors
  - Telegram webhook (secret token + owner `chat_id`, manual link/text -> AI + PDF, inline approve/discard buttons)
  - SMTP email service with modular PDF attachment, daily cap (15/day), duplicate guard, status `sent` + `follow_up_at` (+7d)
  - Unit tests & full local CI verification (web + worker)
- [x] **Phase 4: Web Dashboard, Kanban, Modules Manager, ATS Auditor & Settings** (`04-web-dashboard-ui`)
  - Responsive AppShell (`Plus Jakarta Sans`, `lucide-react`, `sonner` toasts, Swiss high-contrast tokens)
  - CRUD APIs (`/api/jobs`, `/api/jobs/manual`, `/api/modules`, `/api/settings` + GitHub Actions scraper status)
  - 4 screens: Kanban Dashboard (`/`), Modules Manager (`/modules`), ATS Auditor (`/ats`), Settings (`/settings`)
  - Full lint, typecheck, test, audit & production build verification
- [x] **Phase 5: Search Preferences, Pre-filter, BR Scrapers, Gmail Alerts & Observability** (`05-preferences-br-scrapers-observability`)
  - `search_preferences` & `scraper_runs` DB tables + deterministic pre-filter + AI preference context
  - Direct connectors: Gupy API, Vagas.com.br, GitHub Jobs (7d, 5 BR repos), Programathor, Remotar, RemoteOK
  - Anti-block Gmail IMAP alerts scraper (LinkedIn, Indeed, InfoJobs, Glassdoor)
  - Settings UI for search preferences & `scraper_runs` observability table
