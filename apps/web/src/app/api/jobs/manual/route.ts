import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { curateResumeForJob } from "@/lib/ai/curation";
import { AIProviderHttpError, AIStructuredOutputError, createAIProvider } from "@/lib/ai/provider";
import { prisma } from "@/lib/db";
import { isSafePublicUrl } from "@/lib/telegram/security";

const ManualJobSchema = z.object({
  input: z.string().trim().min(10, "Cole o link ou a descrição da vaga (mín. 10 caracteres)."),
  title: z.string().trim().optional(),
  company: z.string().trim().optional(),
});

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = ManualJobSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Entrada inválida." },
        { status: 400 }
      );
    }

    const raw = parsed.data.input;
    const isUrl = /^https?:\/\/\S+$/i.test(raw);

    let url = "";
    let description = raw;
    let title = parsed.data.title || "";
    let company = parsed.data.company || "";

    if (isUrl) {
      if (!isSafePublicUrl(raw)) {
        return NextResponse.json(
          { error: "URL bloqueada por segurança (use apenas links públicos HTTP/HTTPS)." },
          { status: 400 }
        );
      }
      url = raw;
      const host = new URL(raw).hostname.replace(/^www\./, "");
      if (!company) company = host;
      if (!title) title = `Vaga via ${host}`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        const res = await fetch(raw, {
          signal: controller.signal,
          headers: { "User-Agent": "JobPilot-Web/0.1" },
        });
        clearTimeout(timer);
        if (res.ok) {
          const text = stripHtml(await res.text()).slice(0, 8000);
          if (text.length >= 40) {
            description = text;
          }
        }
      } catch {
        // Fallback to URL string if external page blocks fetch
      }
    } else {
      const hash = createHash("sha256").update(raw).digest("hex").slice(0, 16);
      url = `manual://web/${hash}`;
      if (!title) title = raw.split(/\r?\n/)[0]?.trim().slice(0, 80) || "Vaga Manual";
      if (!company) company = "Entrada Manual";
    }

    const activeModules = await prisma.resumeModule.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });

    if (activeModules.length === 0) {
      return NextResponse.json(
        { error: "Cadastre e ative ao menos um módulo de currículo antes de triar vagas." },
        { status: 422 }
      );
    }

    const provider = createAIProvider();
    const curation = await curateResumeForJob(
      {
        jobTitle: title,
        company,
        jobDescription: description.length >= 20 ? description : `${title} - ${description}`,
        modules: activeModules.map((m) => ({
          id: m.id,
          type: m.type,
          title: m.title,
          contentMd: m.contentMd,
          tags: m.tags,
        })),
        maxPageCharacters: 3200,
      },
      provider
    );

    const job = await prisma.job.upsert({
      where: { url },
      update: {
        title,
        company,
        description,
        contactEmail: curation.contactEmail,
        matchScore: new Prisma.Decimal(curation.matchScore),
        status: "pending",
        metadata: {
          strengths: curation.strengths,
          gaps: curation.gaps,
          application_type: curation.applicationType,
        },
      },
      create: {
        source: "web:manual",
        url,
        title,
        company,
        description,
        contactEmail: curation.contactEmail,
        matchScore: new Prisma.Decimal(curation.matchScore),
        status: "pending",
        metadata: {
          strengths: curation.strengths,
          gaps: curation.gaps,
          application_type: curation.applicationType,
        },
      },
    });

    const validUuids = curation.selectedModuleIds.filter((id) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    );

    const application = await prisma.application.create({
      data: {
        jobId: job.id,
        selectedModuleIds: validUuids,
        emailSubject: curation.emailDraft.subject,
        emailBody: curation.emailDraft.body,
      },
    });

    return NextResponse.json(
      {
        job: {
          id: job.id,
          source: job.source,
          url: job.url,
          company: job.company,
          title: job.title,
          description: job.description,
          contactEmail: job.contactEmail,
          matchScore: Number(job.matchScore),
          status: job.status,
          metadata: job.metadata,
          scrapedAt: job.scrapedAt.toISOString(),
          createdAt: job.createdAt.toISOString(),
          application: {
            id: application.id,
            selectedModuleIds: application.selectedModuleIds,
            emailSubject: application.emailSubject,
            emailBody: application.emailBody,
            pdfHash: application.pdfHash,
            sentAt: null,
            followUpAt: null,
          },
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AIStructuredOutputError || error instanceof AIProviderHttpError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    const message = error instanceof Error ? error.message : "Erro ao processar vaga manual.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
