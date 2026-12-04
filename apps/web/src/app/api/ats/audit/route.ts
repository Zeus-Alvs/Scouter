import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AIProviderHttpError, AIStructuredOutputError, createAIProvider } from "@/lib/ai/provider";
import { auditResume } from "@/lib/ats/semantic";
import { prisma } from "@/lib/db";

const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

const JsonAuditBodySchema = z.object({
  resumeText: z.string().min(1, "resumeText is required."),
  jobDescription: z.string().optional(),
  resumeFilename: z.string().optional(),
  persist: z.boolean().default(false),
});

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    let pdfBuffer: Buffer | undefined;
    let rawText: string | undefined;
    let jobDescription: string | undefined;
    let resumeFilename: string | undefined;
    let persist = false;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const textField = formData.get("resumeText");
      const jdField = formData.get("jobDescription");
      const persistField = formData.get("persist");

      jobDescription = typeof jdField === "string" && jdField.trim() ? jdField.trim() : undefined;
      persist = persistField === "true";

      if (file instanceof File) {
        if (file.size === 0) {
          return NextResponse.json({ error: "Uploaded PDF file is empty." }, { status: 400 });
        }
        if (file.size > MAX_PDF_BYTES) {
          return NextResponse.json({ error: "PDF file exceeds the 5 MB limit." }, { status: 413 });
        }
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        if (!isPdf) {
          return NextResponse.json(
            { error: "Only PDF files are supported for file upload." },
            { status: 415 }
          );
        }
        pdfBuffer = Buffer.from(await file.arrayBuffer());
        resumeFilename = file.name;
      } else if (typeof textField === "string" && textField.trim()) {
        rawText = textField.trim();
      } else {
        return NextResponse.json(
          { error: "Provide either a PDF 'file' or 'resumeText'." },
          { status: 400 }
        );
      }
    } else {
      const body: unknown = await request.json();
      const parsed = JsonAuditBodySchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Invalid request payload.", issues: parsed.error.issues },
          { status: 400 }
        );
      }
      rawText = parsed.data.resumeText;
      jobDescription = parsed.data.jobDescription;
      resumeFilename = parsed.data.resumeFilename;
      persist = parsed.data.persist;
    }

    const provider = createAIProvider();
    const report = await auditResume(
      { pdfBuffer, rawText, jobDescription, resumeFilename },
      provider
    );

    let auditId: string | null = null;
    if (persist) {
      const suggestionsPayload = JSON.parse(
        JSON.stringify({
          deterministicIssues: report.deterministic.issues,
          stats: report.deterministic.stats,
          weakBullets: report.semantic?.weakBullets ?? [],
          summaryFeedback: report.semantic?.summaryFeedback ?? null,
        })
      ) as Prisma.InputJsonValue;

      const saved = await prisma.atsAudit.create({
        data: {
          resumeFilename: report.resumeFilename,
          resumeText: report.extractedText,
          jobDescription: jobDescription ?? "",
          atsScore: new Prisma.Decimal(report.finalScore),
          missingKeywords: report.semantic?.missingKeywords ?? [],
          suggestions: suggestionsPayload,
        },
      });
      auditId = saved.id;
    }

    return NextResponse.json({ auditId, ...report }, { status: 200 });
  } catch (error) {
    if (error instanceof AIStructuredOutputError || error instanceof AIProviderHttpError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    const message = error instanceof Error ? error.message : "Failed to run ATS audit.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
