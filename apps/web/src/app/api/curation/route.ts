import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CurationRequestSchema,
  SearchPreferencesInputSchema,
  curateResumeForJob,
  type ResumeModuleInput,
  type SearchPreferencesInput,
} from "@/lib/ai/curation";
import { AIProviderHttpError, AIStructuredOutputError, createAIProvider } from "@/lib/ai/provider";
import { prisma } from "@/lib/db";

const ApiCurationBodySchema = z.object({
  jobTitle: z.string().min(1).optional(),
  company: z.string().min(1).optional(),
  jobDescription: z.string().min(20),
  modules: CurationRequestSchema.shape.modules.optional(),
  searchPreferences: SearchPreferencesInputSchema.optional(),
  maxPageCharacters: z.number().int().min(1200).max(5000).optional(),
});

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = ApiCurationBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    let modules: ResumeModuleInput[] | undefined = parsed.data.modules;
    if (!modules) {
      const dbModules = await prisma.resumeModule.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      modules = dbModules.map((mod) => ({
        id: mod.id,
        type: mod.type,
        title: mod.title,
        contentMd: mod.contentMd,
        tags: mod.tags,
      }));
    }

    if (modules.length === 0) {
      return NextResponse.json(
        { error: "No active resume modules available for curation." },
        { status: 422 }
      );
    }

    let searchPreferences: SearchPreferencesInput | undefined = parsed.data.searchPreferences;
    if (!searchPreferences) {
      const dbPrefs = await prisma.searchPreference
        .findUnique({ where: { id: "default" } })
        .catch(() => null);
      if (dbPrefs) {
        searchPreferences = {
          targetRoles: dbPrefs.targetRoles,
          acceptedSeniorities: dbPrefs.acceptedSeniorities,
          workModels: dbPrefs.workModels,
          acceptedCities: dbPrefs.acceptedCities,
          whitelistStack: dbPrefs.whitelistStack,
          blacklistTerms: dbPrefs.blacklistTerms,
        };
      }
    }

    const provider = createAIProvider();
    const result = await curateResumeForJob(
      {
        jobTitle: parsed.data.jobTitle,
        company: parsed.data.company,
        jobDescription: parsed.data.jobDescription,
        modules,
        searchPreferences,
        maxPageCharacters: parsed.data.maxPageCharacters ?? 3200,
      },
      provider
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof AIStructuredOutputError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    if (error instanceof AIProviderHttpError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    const message = error instanceof Error ? error.message : "Unexpected curation error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
