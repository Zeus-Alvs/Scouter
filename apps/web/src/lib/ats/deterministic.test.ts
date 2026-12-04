import { describe, expect, it, vi } from "vitest";
import type { AIProvider } from "@/lib/ai/provider";
import { runDeterministicAtsAudit } from "@/lib/ats/deterministic";
import { auditResume } from "@/lib/ats/semantic";

const CLEAN_RESUME_TEXT = `
Ana Silva
Senior Software Engineer
ana.silva@example.com | +55 11 99999-0000 | https://linkedin.com/in/anasilva

EXPERIENCE
Acme Corp — Senior Software Engineer (2022 - Present)
- Architected PostgreSQL indexing strategy that reduced p95 API latency by 48%.
- Built automated TypeScript ETL pipeline processing 120k events per day.
- Mentored 4 engineers and lowered CI build time from 14 min to 3 min.

EDUCATION
B.Sc. in Computer Science — Universidade de São Paulo (2018)

SKILLS
TypeScript, Next.js, Python, PostgreSQL, Docker, GitHub Actions
`.trim();

describe("runDeterministicAtsAudit", () => {
  it("passes a clean single-column resume with zero issues and score 100", () => {
    const result = runDeterministicAtsAudit({ text: CLEAN_RESUME_TEXT, pageCount: 1 });
    expect(result.isReadable).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(result.deterministicScore).toBe(100);
    expect(result.stats.detectedSections).toEqual(["experience", "education", "skills"]);
  });

  it("flags non-selectable or image-only PDFs as critical with score 0", () => {
    const result = runDeterministicAtsAudit({ text: "   ", pageCount: 1 });
    expect(result.isReadable).toBe(false);
    expect(result.deterministicScore).toBe(0);
    expect(result.issues.some((i) => i.code === "NON_SELECTABLE_TEXT")).toBe(true);
  });

  it("flags excessive page count (>2 high, 2 medium)", () => {
    const threePages = runDeterministicAtsAudit({ text: CLEAN_RESUME_TEXT, pageCount: 3 });
    expect(threePages.issues).toContainEqual(
      expect.objectContaining({ code: "EXCESSIVE_PAGES", severity: "high" })
    );

    const twoPages = runDeterministicAtsAudit({ text: CLEAN_RESUME_TEXT, pageCount: 2 });
    expect(twoPages.issues).toContainEqual(
      expect.objectContaining({ code: "EXCESSIVE_PAGES", severity: "medium" })
    );
  });

  it("flags missing email, missing secondary contact, and missing standard sections", () => {
    const bareText = `
    João Souza
    Desenvolvedor de Software com foco em sistemas distribuídos e automação de processos em nuvem.
    Trabalhou em múltiplos projetos web construindo APIs REST, bancos relacionais e integrações externas.
    `;
    const result = runDeterministicAtsAudit({ text: bareText, pageCount: 1 });
    const codes = result.issues.map((i) => i.code);
    expect(codes).toContain("MISSING_EMAIL");
    expect(codes).toContain("MISSING_SECONDARY_CONTACT");
    expect(codes).toContain("MISSING_STANDARD_SECTIONS");
  });

  it("detects broken multi-column layout via wide internal whitespace gaps", () => {
    const brokenColumns = [
      "Ana Silva                        SKILLS",
      "ana@example.com                  TypeScript, React",
      "linkedin.com/in/anasilva         PostgreSQL, Python",
      "EXPERIENCE                       EDUCATION",
      "Acme Corp - Engineer             B.Sc. Computer Science",
      "- Built API with 40% gain        USP 2018",
      "- Cut latency by 50%             Honors",
      "- Led 3 projects                 São Paulo",
    ].join("\n");

    const result = runDeterministicAtsAudit({ text: brokenColumns, pageCount: 1 });
    expect(result.issues.some((i) => i.code === "BROKEN_COLUMN_FORMATTING")).toBe(true);
  });

  it("flags low metric density when bullets lack quantifiable outcomes", () => {
    const noMetrics = `
    Carlos Lima | carlos@example.com | https://github.com/carloslima
    EXPERIENCE
    - Responsible for maintaining backend services.
    - Helped team with frontend tasks and bug fixes.
    - Worked on database migrations and documentation.
    - Participated in daily meetings and code reviews.
    EDUCATION
    Computer Science
    SKILLS
    Node.js, PostgreSQL
    `;
    const result = runDeterministicAtsAudit({ text: noMetrics, pageCount: 1 });
    expect(result.issues.some((i) => i.code === "LOW_METRIC_DENSITY")).toBe(true);
  });
});

describe("auditResume", () => {
  it("short-circuits AI call and returns score 0 when PDF text is not selectable", async () => {
    const generateJson = vi.fn();
    const mockProvider: AIProvider = {
      name: "openai",
      model: "mock",
      generateJson,
    };

    const report = await auditResume(
      { rawText: "unreadable", resumeFilename: "scan.pdf" },
      mockProvider
    );
    expect(report.finalScore).toBe(0);
    expect(report.semantic).toBeNull();
    expect(generateJson).not.toHaveBeenCalled();
  });
});
