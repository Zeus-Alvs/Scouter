# JobPilot

Automação de busca de vagas, currículo modular ATS, triagem com IA, disparo de e-mails com aprovação humana e operação híbrida via Web + Telegram.

## Arquitetura do Monorepo

```text
.
├── apps/
│   ├── web/                # Next.js (App Router, TypeScript, Tailwind CSS) + Prisma (PostgreSQL)
│   │   ├── prisma/         # Schema canônico e migrations SQL (Supabase-compatível)
│   │   └── src/
│   └── worker/             # Python 3.12 (SQLAlchemy 2.0, Pydantic Settings, scrapers agendados)
│       ├── src/jobpilot_worker/
│       └── tests/
├── .github/workflows/
│   ├── ci.yml              # Lint, typecheck, testes unitários e auditoria de segurança
│   └── scraper-cron.yml    # Execução agendada (a cada 4h) + dispatch manual do worker
├── .env.example
└── package.json            # npm workspaces
```

## Modelo de Dados (PostgreSQL)

Schema canônico em `apps/web/prisma/schema.prisma`, espelhado em SQLAlchemy 2.0 no worker (`apps/worker/src/jobpilot_worker/models.py`):

- `resume_modules`: blocos modulares de currículo (`summary`, `experience`, `project`, `education`, `skill_group`), conteúdo JSON/Markdown, tags e estado ativo.
- `jobs`: vagas captadas com `source`, `url` (única), `company`, `title`, `description`, `contact_email`, `match_score` e status Kanban (`pending`, `approved`, `sent`, `interview`, `rejected`, `discarded`).
- `applications`: candidaturas vinculadas a `jobs`, módulos selecionados, assunto/corpo de e-mail, `pdf_url`/`pdf_hash`, `sent_at` e `follow_up_at`.
- `ats_audits`: histórico de auditorias manuais de currículos ATS.

## Setup Local

### Pré-requisitos

- Node.js 22+ (testado em 24) e npm 10+
- Python 3.12 e `uv`
- PostgreSQL 15+ (local ou Supabase)

### 1. Variáveis de ambiente

```bash
cp .env.example .env
# Preencha as credenciais no .env local (nunca commitar .env)
```

### 2. Web (`apps/web`)

```bash
npm install
npm run db:generate
npm run db:validate
npm run dev:web
```

Para aplicar migrations em um banco PostgreSQL/Supabase configurado:

```bash
npm run db:migrate:deploy
```

### 3. Worker (`apps/worker`)

```bash
cd apps/worker
uv sync --python 3.12 --extra dev
uv run python -m jobpilot_worker.scraper --dry-run
```

## Qualidade e Verificação Local

### Web (raiz do monorepo)

```bash
npm run format:check
npm run lint
npm run typecheck
npm run db:validate
npm run test
npm run build
```

### Worker (`apps/worker`)

```bash
uv run ruff check .
uv run ruff format --check .
uv run mypy src tests
uv run pytest
uv run bandit -r src -c pyproject.toml
```

## GitHub Actions

- **CI (`ci.yml`)**: roda em `push` e `pull_request` com Prettier, ESLint, `tsc`, Vitest, `prisma validate`, `next build`, `npm audit`, Ruff, Mypy, Pytest, Bandit e Gitleaks.
- **Scraper Cron (`scraper-cron.yml`)**: executa o worker a cada 4 horas (`0 */4 * * *`) e suporta execução manual via `workflow_dispatch` (com flag `dry_run`).
