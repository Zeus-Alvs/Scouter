# Phase 2 Plan: Modular Resume Curation, ATS PDF Generator & ATS Audit Engine (`02-modular-resume-ats-engine`)

## Scope & Decisions
- **Runtime Location:** `apps/web` (Next.js App Router API routes + `src/lib/{ai,resume,ats}`), giving shared TypeScript + Zod types and direct Vitest coverage.
- **AI Abstraction:** Zero heavy vendor SDKs; native `fetch` adapters for **OpenAI** (`OPENAI_API_KEY`, `response_format: json_object`) and **Gemini** (`GEMINI_API_KEY`, `responseMimeType: application/json`), selected via `AI_PROVIDER` (`openai | gemini`), with exponential backoff on `429`/`5xx` and strict Zod validation (`parseStructuredJson`).
- **ATS PDF Renderer:** Canonical single-column HTML/CSS template (`renderAtsResumeHtml`, no layout tables, no images/icons, no progress bars, Inter/Arial, XSS-escaped) + **`pdf-lib`** pure-JS renderer generating a real 100% text-selectable PDF buffer + SHA-256 hash (zero headless browser binary needed in CI/serverless).
- **PDF Text Extraction:** **`unpdf`** (modern ESM/Node PDF.js wrapper) for extracting raw text + page count from uploaded PDFs.

## Execution Waves

### Wave 1 — Dependencies & Env Template
- Add `zod`, `pdf-lib`, `unpdf` to `apps/web/package.json`; update `.env.example` with `AI_PROVIDER` and `GEMINI_API_KEY`.
- Verify `npm audit --audit-level=high` remains at 0 vulnerabilities.

### Wave 2 — AI Provider Abstraction & Modular Resume Curation
- `apps/web/src/lib/ai/provider.ts`: `AIProvider` interface, `OpenAIProvider`, `GeminiProvider`, `createAIProvider()`, `parseStructuredJson()`, retry with exponential backoff.
- `apps/web/src/lib/ai/curation.ts`: Zod schemas + `curateResumeForJob()` (match_score 0-100, strengths/gaps, `contactEmail`, `applicationType: email | external_ats`, ordered `selectedModuleIds` validated against input catalog for 1-page fit, 3-4 line direct email draft).
- `apps/web/src/app/api/curation/route.ts`: `POST /api/curation`.

### Wave 3 — 100% ATS-Friendly Template & PDF Generator
- `apps/web/src/lib/resume/template.ts`: `renderAtsResumeHtml()` (single-column, semantic headings, Inter/Arial, zero tables/images/icons/bars, HTML-escaped).
- `apps/web/src/lib/resume/pdf.ts`: `generateAtsResumePdf()` via `pdf-lib` returning `{ buffer, sha256, pageCount, html }`.
- `apps/web/src/app/api/resume/pdf/route.ts`: `POST /api/resume/pdf`.

### Wave 4 — Manual Resume ATS Audit Engine (Aba ATS)
- `apps/web/src/lib/ats/extract.ts`: `extractPdfText()` using `unpdf`.
- `apps/web/src/lib/ats/deterministic.ts`: Layer 1 rules (non-selectable/scanned PDF, excessive pages, missing contact info, missing standard EN/PT sections, broken multi-column layout, weak bullet heuristics).
- `apps/web/src/lib/ats/semantic.ts`: Layer 2 AI semantic analysis (`atsScore`, `missingKeywords`, `weakBullets` with side-by-side rewrites) + combined `auditResume()` orchestrator.
- `apps/web/src/app/api/ats/audit/route.ts`: `POST /api/ats/audit` supporting `multipart/form-data` (PDF upload) and JSON (`resumeText`), with optional persistence to `ats_audits`.

### Wave 5 — Unit Tests & Full Local Verification
- `apps/web/src/lib/ai/provider.test.ts` (JSON parser, fenced JSON, invalid schema, hallucinated module ID guard).
- `apps/web/src/lib/ats/deterministic.test.ts` (all deterministic ATS rules + clean resume baseline).
- `apps/web/src/lib/resume/template.test.ts` (ATS HTML compliance, XSS escaping, valid PDF buffer + SHA-256).
- Run full suite: `format:check`, `lint`, `typecheck`, `test`, `build`, `npm audit --audit-level=high` (all exit 0).
