import { NextResponse } from "next/server";
import { z } from "zod";
import { ResumeModuleTypeSchema } from "@/lib/ai/curation";
import { prisma } from "@/lib/db";

const CreateModuleSchema = z.object({
  type: ResumeModuleTypeSchema,
  title: z.string().trim().min(2, "Título obrigatório (mín. 2 caracteres).").max(160),
  contentMd: z.string().trim().min(5, "Conteúdo obrigatório.").max(6000),
  tags: z.array(z.string().trim().min(1)).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});

export async function GET() {
  try {
    const modules = await prisma.resumeModule.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({ modules }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao listar módulos.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = CreateModuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const created = await prisma.resumeModule.create({
      data: {
        type: parsed.data.type,
        title: parsed.data.title,
        contentMd: parsed.data.contentMd,
        tags: parsed.data.tags,
        isActive: parsed.data.isActive,
        sortOrder: parsed.data.sortOrder,
      },
    });

    return NextResponse.json({ module: created }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao criar módulo.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
