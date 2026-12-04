import { NextResponse } from "next/server";
import { z } from "zod";
import { ResumeModuleTypeSchema } from "@/lib/ai/curation";
import { prisma } from "@/lib/db";

const UpdateModuleSchema = z.object({
  type: ResumeModuleTypeSchema.optional(),
  title: z.string().trim().min(2).max(160).optional(),
  contentMd: z.string().trim().min(5).max(6000).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body: unknown = await request.json();
    const parsed = UpdateModuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const updated = await prisma.resumeModule.update({
      where: { id },
      data: parsed.data,
    });
    return NextResponse.json({ module: updated }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao atualizar módulo.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    await prisma.resumeModule.delete({ where: { id } });
    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro ao excluir módulo.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
