import { z } from "zod";
import { ResumeModuleInputSchema, type ResumeModuleInput } from "@/lib/ai/curation";

export const ResumeProfileSchema = z.object({
  fullName: z.string().min(2),
  headline: z.string().min(2).optional(),
  email: z.string().email(),
  phone: z.string().min(5).optional(),
  location: z.string().min(2).optional(),
  linkedinUrl: z.string().url().optional(),
  githubUrl: z.string().url().optional(),
  portfolioUrl: z.string().url().optional(),
});

export type ResumeProfile = z.infer<typeof ResumeProfileSchema>;

export const ResumeRenderRequestSchema = z.object({
  profile: ResumeProfileSchema,
  modules: z.array(ResumeModuleInputSchema).min(1),
});

const SECTION_LABELS: Record<ResumeModuleInput["type"], string> = {
  summary: "SUMMARY",
  experience: "EXPERIENCE",
  project: "PROJECTS",
  education: "EDUCATION",
  skill_group: "SKILLS",
};

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
}

export interface ParsedModuleContent {
  paragraphs: string[];
  bullets: string[];
}

export function parseModuleMarkdown(contentMd: string): ParsedModuleContent {
  const paragraphs: string[] = [];
  const bullets: string[] = [];

  for (const rawLine of contentMd.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (bulletMatch?.[1]) {
      bullets.push(stripInlineMarkdown(bulletMatch[1].trim()));
    } else {
      paragraphs.push(stripInlineMarkdown(trimmed.replace(/^#+\s+/, "")));
    }
  }

  return { paragraphs, bullets };
}

function buildContactLine(profile: ResumeProfile): string {
  const parts = [
    profile.email,
    profile.phone,
    profile.location,
    profile.linkedinUrl,
    profile.githubUrl,
    profile.portfolioUrl,
  ].filter((item): item is string => Boolean(item && item.trim()));

  return parts.join(" | ");
}

/**
 * Renders a strictly 100% ATS-friendly single-column HTML document:
 * - Single column only, no layout tables, no images, no SVGs/icons, no progress bars.
 * - Safe sans-serif stack (Inter, Arial, Helvetica), clean margins, 100% selectable text.
 */
export function renderAtsResumeHtml(
  rawProfile: ResumeProfile,
  orderedModules: ResumeModuleInput[]
): string {
  const profile = ResumeProfileSchema.parse(rawProfile);
  const contactLine = buildContactLine(profile);

  const sectionHtmlBlocks: string[] = [];
  let lastType: ResumeModuleInput["type"] | null = null;

  for (const mod of orderedModules) {
    const parsed = parseModuleMarkdown(mod.contentMd);
    const headingTag =
      mod.type !== lastType ? `<h2 class="section-heading">${SECTION_LABELS[mod.type]}</h2>` : "";
    lastType = mod.type;

    const titleHtml =
      mod.type === "summary" ? "" : `<h3 class="item-title">${escapeHtml(mod.title)}</h3>`;

    const paragraphsHtml = parsed.paragraphs
      .map((p) => `<p class="item-paragraph">${escapeHtml(p)}</p>`)
      .join("\n");

    const bulletsHtml =
      parsed.bullets.length > 0
        ? `<ul class="item-bullets">\n${parsed.bullets
            .map((b) => `  <li>${escapeHtml(b)}</li>`)
            .join("\n")}\n</ul>`
        : "";

    sectionHtmlBlocks.push(
      `<section class="resume-block">\n${headingTag}\n${titleHtml}\n${paragraphsHtml}\n${bulletsHtml}\n</section>`
    );
  }

  const headlineHtml = profile.headline
    ? `<p class="headline">${escapeHtml(profile.headline)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(profile.fullName)} — Resume</title>
  <style>
    @page {
      size: A4;
      margin: 14mm 16mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0 auto;
      max-width: 210mm;
      padding: 14mm 16mm;
      font-family: Inter, Arial, Helvetica, sans-serif;
      font-size: 10.5pt;
      line-height: 1.4;
      color: #111111;
      background: #ffffff;
    }
    header {
      border-bottom: 1px solid #222222;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    h1 {
      margin: 0;
      font-size: 18pt;
      font-weight: 700;
      letter-spacing: 0.2px;
    }
    .headline {
      margin: 4px 0 0 0;
      font-size: 11pt;
      font-weight: 600;
      color: #222222;
    }
    .contact {
      margin: 6px 0 0 0;
      font-size: 9.5pt;
      color: #333333;
    }
    .resume-block {
      margin-bottom: 10px;
    }
    .section-heading {
      margin: 12px 0 6px 0;
      padding-bottom: 3px;
      border-bottom: 1px solid #cccccc;
      font-size: 11pt;
      font-weight: 700;
      letter-spacing: 0.6px;
      text-transform: uppercase;
    }
    .item-title {
      margin: 6px 0 3px 0;
      font-size: 10.5pt;
      font-weight: 700;
    }
    .item-paragraph {
      margin: 2px 0 4px 0;
    }
    .item-bullets {
      margin: 3px 0 6px 0;
      padding-left: 18px;
    }
    .item-bullets li {
      margin-bottom: 2px;
    }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(profile.fullName)}</h1>
    ${headlineHtml}
    <p class="contact">${escapeHtml(contactLine)}</p>
  </header>
  <main>
    ${sectionHtmlBlocks.join("\n")}
  </main>
</body>
</html>`;
}
