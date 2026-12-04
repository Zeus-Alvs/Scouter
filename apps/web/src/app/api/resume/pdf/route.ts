import { NextResponse } from "next/server";
import { z } from "zod";
import type { ResumeModuleInput } from "@/lib/ai/curation";
import { prisma } from "@/lib/db";
import { generateAtsResumePdf } from "@/lib/resume/pdf";
import { ResumeProfileSchema, ResumeRenderRequestSchema } from "@/lib/resume/template";

const ApiResumePdfBodySchema = z.union([
  ResumeRenderRequestSchema,
  z.object({
    profile: ResumeProfileSchema,
    moduleIds: z.array(z.string().uuid()).min(1),
  }),
]);

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const format = url.searchParams.get("format");

    const body: unknown = await request.json();
    const parsed = ApiResumePdfBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid resume render payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    let orderedModules: ResumeModuleInput[];

    if ("modules" in parsed.data) {
      orderedModules = parsed.data.modules;
    } else {
      const dbModules = await prisma.resumeModule.findMany({
        where: { id: { in: parsed.data.moduleIds } },
      });
      const byId = new Map(dbModules.map((mod) => [mod.id, mod]));
      orderedModules = parsed.data.moduleIds
        .map((id) => byId.get(id))
        .filter((mod): mod is NonNullable<typeof mod> => Boolean(mod))
        .map((mod) => ({
          id: mod.id,
          type: mod.type,
          title: mod.title,
          contentMd: mod.contentMd,
          tags: mod.tags,
        }));

      if (orderedModules.length === 0) {
        return NextResponse.json(
          { error: "None of the requested moduleIds were found." },
          { status: 404 }
        );
      }
    }

    const generated = await generateAtsResumePdf(parsed.data.profile, orderedModules);

    if (format === "html") {
      return new NextResponse(generated.html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Resume-SHA256": generated.sha256,
          "X-Resume-Pages": String(generated.pageCount),
        },
      });
    }

    return new NextResponse(new Uint8Array(generated.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="resume-ats.pdf"',
        "X-Resume-SHA256": generated.sha256,
        "X-Resume-Pages": String(generated.pageCount),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate ATS resume PDF.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
