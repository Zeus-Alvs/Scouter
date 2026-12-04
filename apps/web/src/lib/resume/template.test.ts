import { describe, expect, it } from "vitest";
import { extractPdfText } from "@/lib/ats/extract";
import { generateAtsResumePdf } from "@/lib/resume/pdf";
import { renderAtsResumeHtml } from "@/lib/resume/template";

const SAMPLE_PROFILE = {
  fullName: "Lucas Ferreira <script>alert(1)</script>",
  headline: "Senior Full-Stack Engineer",
  email: "lucas@example.com",
  location: "São Paulo, BR",
  githubUrl: "https://github.com/lucasferreira",
};

const SAMPLE_MODULES = [
  {
    id: "m1",
    type: "summary" as const,
    title: "Resumo",
    contentMd: "Engenheiro Full-Stack especializado em TypeScript, Next.js e PostgreSQL.",
    tags: ["typescript"],
  },
  {
    id: "m2",
    type: "experience" as const,
    title: "TechCorp — Senior Engineer (2023 - Present)",
    contentMd:
      "- Reduced API response time by 45% via PostgreSQL query tuning.\n- Built modular ATS resume pipeline serving 10k applications.",
    tags: ["postgresql", "nextjs"],
  },
  {
    id: "m3",
    type: "skill_group" as const,
    title: "Core Stack",
    contentMd: "TypeScript, Next.js, Python 3.12, PostgreSQL, Docker, GitHub Actions",
    tags: ["stack"],
  },
];

describe("renderAtsResumeHtml", () => {
  it("renders single-column ATS-safe HTML without tables, images, or SVGs and escapes XSS", () => {
    const html = renderAtsResumeHtml(SAMPLE_PROFILE, SAMPLE_MODULES);

    expect(html).toContain("Inter, Arial, Helvetica, sans-serif");
    expect(html).not.toMatch(/<table\b/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<svg\b/i);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("EXPERIENCE");
    expect(html).toContain("SKILLS");
  });
});

describe("generateAtsResumePdf", () => {
  it("generates a valid 1-page selectable PDF buffer with SHA-256 hash", async () => {
    const cleanProfile = { ...SAMPLE_PROFILE, fullName: "Lucas Ferreira" };
    const generated = await generateAtsResumePdf(cleanProfile, SAMPLE_MODULES);

    expect(generated.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(generated.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(generated.pageCount).toBe(1);

    // Round-trip verification: extracted text must be 100% selectable
    const extracted = await extractPdfText(generated.buffer);
    expect(extracted.pageCount).toBe(1);
    expect(extracted.text).toContain("Lucas Ferreira");
    expect(extracted.text).toContain("lucas@example.com");
    expect(extracted.text).toContain("Reduced API response time by 45%");
  });
});
