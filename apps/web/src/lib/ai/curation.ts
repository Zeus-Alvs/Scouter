import { z } from "zod";
import { AIStructuredOutputError, type AIProvider } from "@/lib/ai/provider";

export const ResumeModuleTypeSchema = z.enum([
  "summary",
  "experience",
  "project",
  "education",
  "skill_group",
]);

export const ResumeModuleInputSchema = z.object({
  id: z.string().min(1),
  type: ResumeModuleTypeSchema,
  title: z.string().min(1),
  contentMd: z.string().min(1),
  tags: z.array(z.string()).default([]),
});

export type ResumeModuleInput = z.infer<typeof ResumeModuleInputSchema>;

export const SearchPreferencesInputSchema = z.object({
  targetRoles: z.array(z.string()).default([]),
  acceptedSeniorities: z.array(z.string()).default([]),
  workModels: z.array(z.string()).default([]),
  acceptedCities: z.array(z.string()).default([]),
  whitelistStack: z.array(z.string()).default([]),
  blacklistTerms: z.array(z.string()).default([]),
});

export type SearchPreferencesInput = z.infer<typeof SearchPreferencesInputSchema>;

export const CurationRequestSchema = z.object({
  jobTitle: z.string().min(1).optional(),
  company: z.string().min(1).optional(),
  jobDescription: z.string().min(20, "jobDescription must have at least 20 characters."),
  modules: z.array(ResumeModuleInputSchema).min(1, "At least one resume module is required."),
  searchPreferences: SearchPreferencesInputSchema.optional(),
  maxPageCharacters: z.number().int().min(1200).max(5000).default(3200),
});

export type CurationRequest = z.infer<typeof CurationRequestSchema>;

const NullableEmailSchema = z
  .string()
  .trim()
  .email()
  .nullable()
  .or(z.literal("").transform(() => null));

export const CurationResultSchema = z.object({
  matchScore: z.number().int().min(0).max(100),
  strengths: z.array(z.string().min(1)).min(1).max(6),
  gaps: z.array(z.string().min(1)).max(6),
  contactEmail: NullableEmailSchema,
  applicationType: z.enum(["email", "external_ats"]),
  selectedModuleIds: z.array(z.string().min(1)).min(1),
  pageBudgetNotes: z.string().min(1),
  emailDraft: z.object({
    subject: z.string().min(3).max(140),
    body: z.string().min(20).max(900),
  }),
});

export type CurationResult = z.infer<typeof CurationResultSchema>;

const CURATION_SYSTEM_PROMPT = `You are a senior technical recruiter and ATS resume strategist.
Respond ONLY with a valid JSON object matching this exact structure:
{
  "matchScore": 0-100 integer,
  "strengths": ["concise strength 1", ...],
  "gaps": ["concise gap 1", ...],
  "contactEmail": "recruiter@company.com" or null,
  "applicationType": "email" or "external_ats",
  "selectedModuleIds": ["module-id-1", "module-id-2", ...],
  "pageBudgetNotes": "brief explanation of how selection fits on 1 page",
  "emailDraft": {
    "subject": "short direct subject",
    "body": "3 to 4 short direct lines connecting selected projects to the role, zero cliches"
  }
}
Rules:
1. Only use module IDs present in the provided catalog. Never invent IDs.
2. Order selectedModuleIds in ideal resume order (summary -> experience -> project -> education -> skill_group) while respecting the 1-page character budget.
3. Set applicationType to "email" only if a contactEmail is explicitly present in the job description; otherwise "external_ats" with contactEmail = null.
4. Keep emailDraft.body to 3-4 concise lines, direct tone, zero generic filler ("I am passionate", "I am writing to express", etc.).`;

export async function curateResumeForJob(
  rawInput: CurationRequest,
  provider: AIProvider
): Promise<CurationResult> {
  const input = CurationRequestSchema.parse(rawInput);

  const catalogSummary = input.modules.map((mod) => ({
    id: mod.id,
    type: mod.type,
    title: mod.title,
    tags: mod.tags,
    charCount: mod.contentMd.length,
    contentMd: mod.contentMd,
  }));

  const userPrompt = JSON.stringify(
    {
      job: {
        title: input.jobTitle ?? null,
        company: input.company ?? null,
        description: input.jobDescription,
      },
      searchPreferences: input.searchPreferences ?? null,
      onePageCharacterBudget: input.maxPageCharacters,
      resumeModulesCatalog: catalogSummary,
    },
    null,
    2
  );

  const result = await provider.generateJson({
    systemPrompt: CURATION_SYSTEM_PROMPT,
    userPrompt,
    schema: CurationResultSchema,
    temperature: 0.15,
  });

  const validIds = new Set(input.modules.map((mod) => mod.id));
  const unknownIds = result.selectedModuleIds.filter((id) => !validIds.has(id));
  if (unknownIds.length > 0) {
    throw new AIStructuredOutputError(
      `Model returned unknown module IDs: ${unknownIds.join(", ")}`,
      JSON.stringify(result)
    );
  }

  const dedupedIds = Array.from(new Set(result.selectedModuleIds));
  return {
    ...result,
    selectedModuleIds: dedupedIds,
  };
}
