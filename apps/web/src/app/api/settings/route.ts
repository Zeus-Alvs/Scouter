import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const UpdateSettingsSchema = z.object({
  dailyEmailLimit: z.number().int().min(1).max(100),
  matchNotifyThreshold: z.number().int().min(0).max(100),
  profileName: z.string().trim().max(120).default(""),
  profileHeadline: z.string().trim().max(160).default(""),
  profileEmail: z.string().trim().email().or(z.literal("")).default(""),
  profileLocation: z.string().trim().max(120).default(""),
  profileLinkedin: z.string().trim().url().or(z.literal("")).default(""),
  profileGithub: z.string().trim().url().or(z.literal("")).default(""),
});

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

export async function GET() {
  const [scraperStatus, dbSettings] = await Promise.all([
    fetchLastScraperRun(),
    prisma.appSetting.findUnique({ where: { id: "default" } }).catch(() => null),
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

  return NextResponse.json({ settings, scraperStatus }, { status: 200 });
}

export async function PATCH(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = UpdateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Configurações inválidas." },
        { status: 400 }
      );
    }

    const saved = await prisma.appSetting.upsert({
      where: { id: "default" },
      update: parsed.data,
      create: { id: "default", ...parsed.data },
    });

    return NextResponse.json({ settings: saved }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao salvar configurações.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
