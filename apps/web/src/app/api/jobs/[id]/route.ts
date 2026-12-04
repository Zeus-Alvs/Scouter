import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const PatchJobSchema = z.object({
  status: z.enum(["pending", "approved", "sent", "interview", "rejected", "discarded"]).optional(),
  contactEmail: z
    .string()
    .trim()
    .email()
    .nullable()
    .or(z.literal("").transform(() => null))
    .optional(),
  emailSubject: z.string().trim().min(1).max(200).optional(),
  emailBody: z.string().trim().min(1).max(5000).optional(),
  selectedModuleIds: z.array(z.string().uuid()).optional(),
});

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const job = await prisma.job.findUnique({
      where: { id },
      include: { applications: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (!job) {
      return NextResponse.json({ error: "Vaga não encontrada." }, { status: 404 });
    }
    return NextResponse.json({ job }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao buscar vaga.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body: unknown = await request.json();
    const parsed = PatchJobSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const updatedJob = await prisma.job.update({
      where: { id },
      data: {
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.contactEmail !== undefined
          ? { contactEmail: parsed.data.contactEmail }
          : {}),
      },
      include: { applications: { orderBy: { createdAt: "desc" }, take: 1 } },
    });

    const hasDraftUpdates =
      parsed.data.emailSubject !== undefined ||
      parsed.data.emailBody !== undefined ||
      parsed.data.selectedModuleIds !== undefined;

    let latestApp = updatedJob.applications[0] ?? null;

    if (hasDraftUpdates) {
      if (latestApp) {
        latestApp = await prisma.application.update({
          where: { id: latestApp.id },
          data: {
            ...(parsed.data.emailSubject !== undefined
              ? { emailSubject: parsed.data.emailSubject }
              : {}),
            ...(parsed.data.emailBody !== undefined ? { emailBody: parsed.data.emailBody } : {}),
            ...(parsed.data.selectedModuleIds !== undefined
              ? { selectedModuleIds: parsed.data.selectedModuleIds }
              : {}),
          },
        });
      } else {
        latestApp = await prisma.application.create({
          data: {
            jobId: id,
            selectedModuleIds: parsed.data.selectedModuleIds ?? [],
            emailSubject: parsed.data.emailSubject ?? `Candidatura — ${updatedJob.title}`,
            emailBody: parsed.data.emailBody ?? "",
          },
        });
      }
    }

    return NextResponse.json(
      {
        job: {
          id: updatedJob.id,
          source: updatedJob.source,
          url: updatedJob.url,
          company: updatedJob.company,
          title: updatedJob.title,
          description: updatedJob.description,
          contactEmail: updatedJob.contactEmail,
          matchScore: updatedJob.matchScore !== null ? Number(updatedJob.matchScore) : null,
          status: updatedJob.status,
          metadata: updatedJob.metadata,
          scrapedAt: updatedJob.scrapedAt.toISOString(),
          createdAt: updatedJob.createdAt.toISOString(),
          application: latestApp
            ? {
                id: latestApp.id,
                selectedModuleIds: latestApp.selectedModuleIds,
                emailSubject: latestApp.emailSubject,
                emailBody: latestApp.emailBody,
                pdfHash: latestApp.pdfHash,
                sentAt: latestApp.sentAt?.toISOString() ?? null,
                followUpAt: latestApp.followUpAt?.toISOString() ?? null,
              }
            : null,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao atualizar vaga.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    await prisma.job.delete({ where: { id } });
    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao excluir vaga.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
