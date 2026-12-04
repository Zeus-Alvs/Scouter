import { z } from "zod";
import type { AIProvider } from "@/lib/ai/provider";
import { runDeterministicAtsAudit, type DeterministicAuditResult } from "@/lib/ats/deterministic";
import { extractPdfText } from "@/lib/ats/extract";

export const WeakBulletRewriteSchema = z.object({
  original: z.string().min(1),
  reason: z.string().min(1),
  rewritten: z.string().min(1),
});

export const SemanticAtsAuditSchema = z.object({
  atsScore: z.number().int().min(0).max(100),
  missingKeywords: z.array(z.string().min(1)).max(25),
  weakBullets: z.array(WeakBulletRewriteSchema).max(10),
  summaryFeedback: z.string().min(1),
});

export type SemanticAtsAudit = z.infer<typeof SemanticAtsAuditSchema>;

export interface FullAtsAuditReport {
  finalScore: number;
  resumeFilename: string | null;
  extractedText: string;
  deterministic: DeterministicAuditResult;
  semantic: SemanticAtsAudit | null;
}

const ATS_AUDIT_SYSTEM_PROMPT = `You are an expert ATS (Applicant Tracking System) auditor and senior technical resume reviewer.
Respond ONLY with a valid JSON object matching this exact structure:
{
  "atsScore": 0-100 integer,
  "missingKeywords": ["keyword 1", "keyword 2"],
  "weakBullets": [
    {
      "original": "exact weak bullet from resume",
      "reason": "why it is weak (e.g. lacks action verb or measurable impact)",
      "rewritten": "strong action-verb + concrete metric rewrite"
    }
  ],
  "summaryFeedback": "concise actionable summary (2-4 sentences)"
}
Rules:
1. If jobDescription is provided, extract critical technical/domain keywords missing from the resume into missingKeywords. If jobDescription is null, list only glaring role-standard keywords missing or return [].
2. Identify weak bullets lacking strong action verbs or measurable outcomes and provide direct side-by-side rewrites without inventing fake numbers (use realistic placeholders like [X%] only when needed).
3. Keep all feedback direct, concrete, and in the same language as the resume.`;

export async function runSemanticAtsAudit(
  input: { resumeText: string; jobDescription?: string | null },
  provider: AIProvider
): Promise<SemanticAtsAudit> {
  const userPrompt = JSON.stringify(
    {
      resumeText: input.resumeText,
      jobDescription: input.jobDescription?.trim() || null,
    },
    null,
    2
  );

  return provider.generateJson({
    systemPrompt: ATS_AUDIT_SYSTEM_PROMPT,
    userPrompt,
    schema: SemanticAtsAuditSchema,
    temperature: 0.15,
  });
}

export interface AuditResumeInput {
  pdfBuffer?: Buffer | Uint8Array;
  rawText?: string;
  jobDescription?: string;
  resumeFilename?: string;
}

export async function auditResume(
  input: AuditResumeInput,
  provider: AIProvider
): Promise<FullAtsAuditReport> {
  let extractedText = input.rawText?.trim() ?? "";
  let pageCount: number | undefined;

  if (input.pdfBuffer) {
    const extracted = await extractPdfText(input.pdfBuffer);
    extractedText = extracted.text;
    pageCount = extracted.pageCount;
  }

  const deterministic = runDeterministicAtsAudit({
    text: extractedText,
    pageCount,
  });

  if (!deterministic.isReadable) {
    return {
      finalScore: 0,
      resumeFilename: input.resumeFilename ?? null,
      extractedText,
      deterministic,
      semantic: null,
    };
  }

  const semantic = await runSemanticAtsAudit(
    {
      resumeText: extractedText,
      jobDescription: input.jobDescription,
    },
    provider
  );

  // Blend 30% deterministic structural hygiene + 70% semantic ATS relevance
  const finalScore = Math.round(deterministic.deterministicScore * 0.3 + semantic.atsScore * 0.7);

  return {
    finalScore,
    resumeFilename: input.resumeFilename ?? null,
    extractedText,
    deterministic,
    semantic,
  };
}
