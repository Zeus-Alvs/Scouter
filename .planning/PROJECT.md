# JobPilot — Project Overview

## Vision
Automação de busca de vagas, currículo modular ATS, triagem com IA, disparo de e-mails com aprovação humana e operação híbrida via Web + Telegram.

## Architecture Decisions
- **Monorepo:** `apps/web` (Next.js App Router, TypeScript, Tailwind CSS) + `apps/worker` (Python 3.12).
- **Package Management:** `npm` workspaces (Node 24) + `uv` / `pyproject.toml` (Python 3.12).
- **Database:** PostgreSQL (Supabase-compatible). Canonical schema and SQL migrations managed via Prisma (`apps/web/prisma/`); mirrored by SQLAlchemy 2.0 models in `apps/worker` without duplicate migration runners.
- **Core Tables:** `resume_modules`, `jobs`, `applications`, `ats_audits`.
- **CI/CD & Automation:** GitHub Actions (`ci.yml` for lint, typecheck, unit tests, Gitleaks, `npm audit`, `bandit`; `scraper-cron.yml` every 4h + `workflow_dispatch`).
