import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const SettingsFieldsSchema = z.object({
  dailyEmailLimit: z.number().int().min(1).max(100),
  matchNotifyThreshold: z.number().int().min(0).max(100),
  profileName: z.string().trim().max(120).default(""),
  profileHeadline: z.string().trim().max(160).default(""),
  profileEmail: z.string().trim().email().or(z.literal("")).default(""),
  profileLocation: z.string().trim().max(120).default(""),
  profileLinkedin: z.string().trim().url().or(z.literal("")).default(""),
  profileGithub: z.string().trim().url().or(z.literal("")).default(""),
});

const SearchPreferencesFieldsSchema = z.object({
  targetRoles: z.array(z.string().trim().min(1)).default([]),
  acceptedSeniorities: z
    .array(z.enum(["intern", "junior", "mid", "senior"]))
    .default(["intern", "junior", "mid"]),
  workModels: z.array(z.enum(["remote", "hybrid", "onsite"])).default(["remote", "hybrid"]),
  acceptedCities: z.array(z.string().trim().min(1)).default([]),
  whitelistStack: z.array(z.string().trim().min(1)).default([]),
  blacklistTerms: z.array(z.string().trim().min(1)).default([]),
});

const PatchPayloadSchema = z.union([
  z.object({
    settings: SettingsFieldsSchema.optional(),
    searchPreferences: SearchPreferencesFieldsSchema.optional(),
  }),
  SettingsFieldsSchema,
]);

interface ScraperRunStatus {
  configured: boolean;
  status: string | null;
  conclusion: string | null;
  updatedAt: string | null;
  htmlUrl: string | null;
  error?: string;
}

async function fetchLastScraperRun(): Promise<ScraperRunStatus> {
  const repo = process.env.GITHUB_REPOSITORY?.trim();
  if (!repo) {
    return {
      configured: false,
      status: null,
      conclusion: null,
      updatedAt: null,
      htmlUrl: null,
    };
  }

  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "JobPilot-Web/0.1",
    };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/scraper-cron.yml/runs?per_page=1`,
      { headers, next: { revalidate: 60 } }
    );
    if (!res.ok) {
      return {
        configured: true,
        status: null,
        conclusion: null,
        updatedAt: null,
        htmlUrl: null,
        error: `GitHub API HTTP ${res.status}`,
      };
    }

    const payload = (await res.json()) as {
      workflow_runs?: Array<{
        status?: string;
        conclusion?: string | null;
        updated_at?: string;
        html_url?: string;
      }>;
    };

    const latest = payload.workflow_runs?.[0];
    return {
      configured: true,
      status: latest?.status ?? null,
      conclusion: latest?.conclusion ?? null,
      updatedAt: latest?.updated_at ?? null,
      htmlUrl: latest?.html_url ?? null,
    };
  } catch (error) {
    return {
      configured: true,
      status: null,
      conclusion: null,
      updatedAt: null,
      htmlUrl: null,
      error: error instanceof Error ? error.message : "Erro ao consultar GitHub Actions.",
    };
  }
}

function getEnvDefaults() {
  return {
    dailyEmailLimit: Number(process.env.EMAIL_DAILY_LIMIT || "15"),
    matchNotifyThreshold: Number(process.env.MATCH_NOTIFY_THRESHOLD || "75"),
    profileName: process.env.RESUME_PROFILE_NAME || "",
    profileHeadline: process.env.RESUME_PROFILE_HEADLINE || "",
    profileEmail: process.env.RESUME_PROFILE_EMAIL || "",
    profileLocation: process.env.RESUME_PROFILE_LOCATION || "",
    profileLinkedin: process.env.RESUME_PROFILE_LINKEDIN || "",
    profileGithub: process.env.RESUME_PROFILE_GITHUB || "",
  };
}

const DEFAULT_PREFERENCES = {
  targetRoles: [] as string[],
  acceptedSeniorities: ["intern", "junior", "mid"] as Array<"intern" | "junior" | "mid" | "senior">,
  workModels: ["remote", "hybrid"] as Array<"remote" | "hybrid" | "onsite">,
  acceptedCities: [] as string[],
  whitelistStack: [] as string[],
  blacklistTerms: [] as string[],
};

export async function GET() {
  const [scraperStatus, dbSettings, dbPrefs, recentRuns] = await Promise.all([
    fetchLastScraperRun(),
    prisma.appSetting.findUnique({ where: { id: "default" } }).catch(() => null),
    prisma.searchPreference.findUnique({ where: { id: "default" } }).catch(() => null),
    prisma.scraperRun
      .findMany({
        orderBy: { startedAt: "desc" },
        take: 20,
      })
      .catch(() => []),
  ]);

  const defaults = getEnvDefaults();
  const settings = dbSettings
    ? {
        dailyEmailLimit: dbSettings.dailyEmailLimit,
        matchNotifyThreshold: dbSettings.matchNotifyThreshold,
        profileName: dbSettings.profileName || defaults.profileName,
        profileHeadline: dbSettings.profileHeadline || defaults.profileHeadline,
        profileEmail: dbSettings.profileEmail || defaults.profileEmail,
        profileLocation: dbSettings.profileLocation || defaults.profileLocation,
        profileLinkedin: dbSettings.profileLinkedin || defaults.profileLinkedin,
        profileGithub: dbSettings.profileGithub || defaults.profileGithub,
      }
    : defaults;

  const searchPreferences = dbPrefs
    ? {
        targetRoles: dbPrefs.targetRoles,
        acceptedSeniorities: dbPrefs.acceptedSeniorities,
        workModels: dbPrefs.workModels,
        acceptedCities: dbPrefs.acceptedCities,
        whitelistStack: dbPrefs.whitelistStack,
        blacklistTerms: dbPrefs.blacklistTerms,
      }
    : DEFAULT_PREFERENCES;

  const recentScraperRuns = recentRuns.map((run) => ({
    id: run.id,
    source: run.source,
    status: run.status,
    foundCount: run.foundCount,
    filteredOutCount: run.filteredOutCount,
    sentToAiCount: run.sentToAiCount,
    persistedCount: run.persistedCount,
    errorMessage: run.errorMessage,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt.toISOString(),
  }));

  return NextResponse.json(
    { settings, searchPreferences, scraperStatus, recentScraperRuns },
    { status: 200 }
  );
}

export async function PATCH(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = PatchPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Configurações inválidas." },
        { status: 400 }
      );
    }

    const isWrapped = "settings" in parsed.data || "searchPreferences" in parsed.data;
    const settingsInput = isWrapped
      ? (parsed.data as { settings?: z.infer<typeof SettingsFieldsSchema> }).settings
      : (parsed.data as z.infer<typeof SettingsFieldsSchema>);
    const prefsInput = isWrapped
      ? (parsed.data as { searchPreferences?: z.infer<typeof SearchPreferencesFieldsSchema> })
          .searchPreferences
      : undefined;

    let savedSettings = null;
    if (settingsInput) {
      savedSettings = await prisma.appSetting.upsert({
        where: { id: "default" },
        update: settingsInput,
        create: { id: "default", ...settingsInput },
      });
    }

    let savedPreferences = null;
    if (prefsInput) {
      savedPreferences = await prisma.searchPreference.upsert({
        where: { id: "default" },
        update: prefsInput,
        create: { id: "default", ...prefsInput },
      });
    }

    return NextResponse.json(
      {
        ...(savedSettings ? { settings: savedSettings } : {}),
        ...(savedPreferences ? { searchPreferences: savedPreferences } : {}),
      },
      { status: 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao salvar configurações.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
