# Phase 4 Plan: Complete Frontend Dashboard, Modules Manager, ATS Auditor & Settings (`04-web-dashboard-ui`)

## Design System & Accessibility Contract (`ui-ux-pro-max` + `frontend-completo` + `interface-quality` + `ask-sonner`)
- **Style:** Minimalism & Swiss Style — solid high-contrast surfaces (`#F8FAFC` canvas, `#FFFFFF` cards, `#0F172A` text, `#475569` muted, `#E2E8F0` borders, `#0369A1` primary, `#15803D` success, `#B45309` warning, `#DC2626` destructive).
- **Strict Rules:** Zero gradients, zero purple backgrounds, zero emojis as icons (`lucide-react`), zero eyebrow pills/badges, zero scroll animations, zero fake/placeholder metrics, sans-serif only (`Plus Jakarta Sans` via `next/font/google`).
- **Toasts:** Single `<Toaster position="bottom-right" richColors />` mounted once in `app/layout.tsx` (`sonner`).
- **Accessibility:** Semantic landmarks, visible `focus-visible` rings, `aria-label` on icon buttons, `role="dialog"` + `aria-modal="true"` + `Escape` close on modals/drawers, keyboard-accessible status transitions, 44px touch targets on mobile, `prefers-reduced-motion` respected.

## Execution Waves

### Wave 1 — Dependencies, DB Settings Migration & AppShell
- Install `lucide-react` and `sonner` in `apps/web/package.json`; verify `npm audit --audit-level=high` = 0.
- Add `AppSetting` model to `apps/web/prisma/schema.prisma` + SQL migration `20261204000000_add_app_settings/migration.sql`.
- Update `apps/web/src/app/layout.tsx` (`Plus Jakarta Sans`, `<Toaster />`, responsive `<AppShell>` navigation for `/`, `/modules`, `/ats`, `/settings`) and `globals.css`.

### Wave 2 — Backend CRUD & Settings API Routes
- `apps/web/src/app/api/jobs/route.ts` (`GET /api/jobs`)
- `apps/web/src/app/api/jobs/manual/route.ts` (`POST /api/jobs/manual`)
- `apps/web/src/app/api/jobs/[id]/route.ts` (`GET`, `PATCH`, `DELETE`)
- `apps/web/src/app/api/modules/route.ts` (`GET`, `POST`)
- `apps/web/src/app/api/modules/[id]/route.ts` (`PATCH`, `DELETE`)
- `apps/web/src/app/api/settings/route.ts` (`GET`, `PATCH` + real GitHub Actions last `scraper-cron.yml` run lookup when `GITHUB_REPOSITORY` is configured).
- `apps/web/src/app/jobs/[id]/page.tsx` (deep link redirect to `/?job=<id>` for Telegram button).

### Wave 3 — Dashboard & Kanban de Vagas (`/`)
- `apps/web/src/components/kanban/KanbanBoard.tsx`: 4 columns (`Pendentes`, `Aprovadas/Enviadas`, `Entrevista`, `Descartadas`), skeletons, empty states, `+ Nova Vaga Manual` modal.
- `apps/web/src/components/kanban/JobDetailDrawer.tsx`: `match_score`, strengths/gaps, editable destination email + draft subject/body, live ATS preview iframe, `Aprovar e Enviar` + `Baixar PDF` + status switcher.

### Wave 4 — Gerenciador de Módulos (`/modules`), Corretor ATS (`/ats`) & Configurações (`/settings`)
- `/modules`: CRUD form + filter by type + active toggle + reorder up/down + live split-pane ATS preview + `Baixar PDF`.
- `/ats`: Drag-and-drop PDF upload + paste text fallback + optional job description + structured result panel (overall score, deterministic checklist, missing keywords, side-by-side "Antes vs. Sugestão de Reescrita" with copy button).
- `/settings`: Validated settings form (daily send cap, minimum Telegram match score, resume profile) + live GitHub Actions scraper status card.

### Wave 5 — Verification Gate
- `npm run format`, `npm run format:check`, `npm run db:validate`, `npm run db:generate`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm audit --audit-level=high` (all exit 0).
