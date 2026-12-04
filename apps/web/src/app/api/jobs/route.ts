import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    const jobs = await prisma.job.findMany({
      orderBy: [{ matchScore: "desc" }, { createdAt: "desc" }],
      include: {
        applications: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    const serialized = jobs.map((job) => ({
      id: job.id,
      source: job.source,
      url: job.url,
      company: job.company,
      title: job.title,
      description: job.description,
      contactEmail: job.contactEmail,
      matchScore: job.matchScore !== null ? Number(job.matchScore) : null,
      status: job.status,
      metadata: job.metadata,
      scrapedAt: job.scrapedAt.toISOString(),
      createdAt: job.createdAt.toISOString(),
      application: job.applications[0]
        ? {
            id: job.applications[0].id,
            selectedModuleIds: job.applications[0].selectedModuleIds,
            emailSubject: job.applications[0].emailSubject,
            emailBody: job.applications[0].emailBody,
            pdfHash: job.applications[0].pdfHash,
            sentAt: job.applications[0].sentAt?.toISOString() ?? null,
            followUpAt: job.applications[0].followUpAt?.toISOString() ?? null,
          }
        : null,
    }));

    return NextResponse.json({ jobs: serialized }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load jobs.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
