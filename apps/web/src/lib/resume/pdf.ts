import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ResumeModuleInput } from "@/lib/ai/curation";
import {
  ResumeProfileSchema,
  parseModuleMarkdown,
  renderAtsResumeHtml,
  type ResumeProfile,
} from "@/lib/resume/template";

export interface GeneratedResumePdf {
  buffer: Buffer;
  sha256: string;
  pageCount: number;
  html: string;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 46;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 44;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const SECTION_LABELS: Record<ResumeModuleInput["type"], string> = {
  summary: "SUMMARY",
  experience: "EXPERIENCE",
  project: "PROJECTS",
  education: "EDUCATION",
  skill_group: "SKILLS",
};

/**
 * WinAnsi standard PDF fonts do not support arbitrary Unicode glyphs (e.g. emojis or fancy dashes).
 * Normalize common punctuation so pdf-lib never throws encoding errors and ATS text stays clean.
 */
function sanitizeForWinAnsi(text: string): string {
  return text
    .replaceAll("–", "-")
    .replaceAll("—", "-")
    .replaceAll("•", "-")
    .replaceAll("“", '"')
    .replaceAll("”", '"')
    .replaceAll("‘", "'")
    .replaceAll("’", "'")
    .replaceAll("\u00a0", " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safeText = sanitizeForWinAnsi(text).trim();
  if (!safeText) {
    return [];
  }

  const words = safeText.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }
      current = word;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

export async function generateAtsResumePdf(
  rawProfile: ResumeProfile,
  orderedModules: ResumeModuleInput[]
): Promise<GeneratedResumePdf> {
  const profile = ResumeProfileSchema.parse(rawProfile);
  const html = renderAtsResumeHtml(profile, orderedModules);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${sanitizeForWinAnsi(profile.fullName)} - Resume`);
  pdfDoc.setAuthor(sanitizeForWinAnsi(profile.fullName));
  pdfDoc.setCreator("JobPilot ATS Resume Generator");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const textColor = rgb(0.08, 0.08, 0.08);
  const mutedColor = rgb(0.25, 0.25, 0.25);
  const ruleColor = rgb(0.75, 0.75, 0.75);

  let page: PDFPage = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  let cursorY = A4_HEIGHT - MARGIN_TOP;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
      cursorY = A4_HEIGHT - MARGIN_TOP;
    }
  };

  const drawLines = (
    lines: string[],
    options: {
      font: PDFFont;
      size: number;
      lineHeight: number;
      indent?: number;
      color?: ReturnType<typeof rgb>;
    }
  ) => {
    const indent = options.indent ?? 0;
    const color = options.color ?? textColor;
    for (const line of lines) {
      ensureSpace(options.lineHeight);
      page.drawText(line, {
        x: MARGIN_X + indent,
        y: cursorY - options.size,
        size: options.size,
        font: options.font,
        color,
      });
      cursorY -= options.lineHeight;
    }
  };

  // Header
  drawLines(wrapText(profile.fullName, fontBold, 17, CONTENT_WIDTH), {
    font: fontBold,
    size: 17,
    lineHeight: 21,
  });

  if (profile.headline) {
    drawLines(wrapText(profile.headline, fontBold, 10.5, CONTENT_WIDTH), {
      font: fontBold,
      size: 10.5,
      lineHeight: 14,
      color: mutedColor,
    });
  }

  const contactLine = [
    profile.email,
    profile.phone,
    profile.location,
    profile.linkedinUrl,
    profile.githubUrl,
    profile.portfolioUrl,
  ]
    .filter((item): item is string => Boolean(item && item.trim()))
    .join(" | ");

  drawLines(wrapText(contactLine, fontRegular, 9.5, CONTENT_WIDTH), {
    font: fontRegular,
    size: 9.5,
    lineHeight: 13,
    color: mutedColor,
  });

  cursorY -= 4;
  page.drawLine({
    start: { x: MARGIN_X, y: cursorY },
    end: { x: A4_WIDTH - MARGIN_X, y: cursorY },
    thickness: 0.8,
    color: textColor,
  });
  cursorY -= 10;

  // Ordered single-column sections
  let lastType: ResumeModuleInput["type"] | null = null;

  for (const mod of orderedModules) {
    if (mod.type !== lastType) {
      cursorY -= 4;
      ensureSpace(22);
      page.drawText(SECTION_LABELS[mod.type], {
        x: MARGIN_X,
        y: cursorY - 10.5,
        size: 10.5,
        font: fontBold,
        color: textColor,
      });
      cursorY -= 14;
      page.drawLine({
        start: { x: MARGIN_X, y: cursorY },
        end: { x: A4_WIDTH - MARGIN_X, y: cursorY },
        thickness: 0.5,
        color: ruleColor,
      });
      cursorY -= 7;
      lastType = mod.type;
    }

    if (mod.type !== "summary") {
      drawLines(wrapText(mod.title, fontBold, 10, CONTENT_WIDTH), {
        font: fontBold,
        size: 10,
        lineHeight: 13.5,
      });
    }

    const parsed = parseModuleMarkdown(mod.contentMd);

    for (const paragraph of parsed.paragraphs) {
      drawLines(wrapText(paragraph, fontRegular, 9.5, CONTENT_WIDTH), {
        font: fontRegular,
        size: 9.5,
        lineHeight: 13,
      });
    }

    for (const bullet of parsed.bullets) {
      const wrapped = wrapText(bullet, fontRegular, 9.5, CONTENT_WIDTH - 14);
      wrapped.forEach((line, idx) => {
        const prefix = idx === 0 ? "- " : "  ";
        drawLines([`${prefix}${line}`], {
          font: fontRegular,
          size: 9.5,
          lineHeight: 13,
          indent: 6,
        });
      });
    }

    cursorY -= 4;
  }

  const pdfBytes = await pdfDoc.save();
  const buffer = Buffer.from(pdfBytes);
  const sha256 = createHash("sha256").update(buffer).digest("hex");

  return {
    buffer,
    sha256,
    pageCount: pdfDoc.getPageCount(),
    html,
  };
}
