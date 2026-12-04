import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { curateResumeForJob, type CurationResult, type ResumeModuleInput } from "@/lib/ai/curation";
import type { AIProvider } from "@/lib/ai/provider";
import { prisma } from "@/lib/db";
import { EmailGuardError, sendApplicationEmail } from "@/lib/email/mailer";
import { generateAtsResumePdf } from "@/lib/resume/pdf";
import { loadDefaultResumeProfile } from "@/lib/resume/profile";
import type { ResumeProfile } from "@/lib/resume/template";
import type { TelegramClient, TelegramInlineButton } from "@/lib/telegram/client";
import { isSafePublicUrl } from "@/lib/telegram/security";

export const TelegramUpdateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      message_id: z.number(),
      chat: z.object({ id: z.union([z.number(), z.string()]) }),
      text: z.string().optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      message: z
        .object({
          chat: z.object({ id: z.union([z.number(), z.string()]) }),
        })
        .optional(),
    })
    .optional(),
});

export type TelegramUpdate = z.infer<typeof TelegramUpdateSchema>;

export interface TelegramWorkflowStore {
  getActiveModules(): Promise<ResumeModuleInput[]>;
  saveManualJobAndDraft(input: {
    url: string;
    company: string;
    title: string;
    description: string;
    curation: CurationResult;
    pdfHash: string;
  }): Promise<{ jobId: string }>;
  discardJob(jobId: string): Promise<void>;
}

export function createPrismaTelegramStore(): TelegramWorkflowStore {
  return {
    async getActiveModules() {
      const rows = await prisma.resumeModule.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      return rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        contentMd: row.contentMd,
        tags: row.tags,
      }));
    },

    async saveManualJobAndDraft(input) {
      const job = await prisma.job.upsert({
        where: { url: input.url },
        update: {
          description: input.description,
          contactEmail: input.curation.contactEmail,
          matchScore: new Prisma.Decimal(input.curation.matchScore),
          status: "pending",
          metadata: {
            strengths: input.curation.strengths,
            gaps: input.curation.gaps,
            application_type: input.curation.applicationType,
          },
        },
        create: {
          source: "telegram:manual",
          url: input.url,
          company: input.company,
          title: input.title,
          description: input.description,
          contactEmail: input.curation.contactEmail,
          matchScore: new Prisma.Decimal(input.curation.matchScore),
          status: "pending",
          metadata: {
            strengths: input.curation.strengths,
            gaps: input.curation.gaps,
            application_type: input.curation.applicationType,
          },
        },
      });

      const validModuleUuids = input.curation.selectedModuleIds.filter((id) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      );

      await prisma.application.create({
        data: {
          jobId: job.id,
          selectedModuleIds: validModuleUuids,
          emailSubject: input.curation.emailDraft.subject,
          emailBody: input.curation.emailDraft.body,
          pdfHash: input.pdfHash,
        },
      });

      return { jobId: job.id };
    },

    async discardJob(jobId) {
      await prisma.job.update({
        where: { id: jobId },
        data: { status: "discarded" },
      });
    },
  };
}

export function extractChatIdFromUpdate(update: TelegramUpdate): string | null {
  if (update.message?.chat?.id !== undefined) {
    return String(update.message.chat.id);
  }
  if (update.callback_query?.message?.chat?.id !== undefined) {
    return String(update.callback_query.message.chat.id);
  }
  return null;
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function resolveManualInput(rawText: string): Promise<{
  url: string;
  description: string;
  title: string;
  company: string;
}> {
  const trimmed = rawText.trim();
  const singleUrlMatch = /^(https?:\/\/\S+)$/i.exec(trimmed);

  if (singleUrlMatch?.[1]) {
    const url = singleUrlMatch[1];
    if (!isSafePublicUrl(url)) {
      throw new Error("URL bloqueada por política de segurança (apenas URLs públicas HTTP/HTTPS).");
    }

    let extractedText = "";
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "JobPilot-Bot/0.1" },
      });
      clearTimeout(timer);
      if (response.ok) {
        extractedText = stripHtmlToPlainText(await response.text()).slice(0, 8000);
      }
    } catch {
      extractedText = "";
    }

    const host = new URL(url).hostname.replace(/^www\./, "");
    const description =
      extractedText.length >= 40
        ? extractedText
        : `Vaga enviada via link (${url}). Extraia o máximo possível do contexto disponível.`;

    return {
      url,
      description,
      title: `Vaga via ${host}`,
      company: host,
    };
  }

  const hash = createHash("sha256").update(trimmed).digest("hex").slice(0, 16);
  const firstLine = trimmed.split(/\r?\n/)[0]?.trim().slice(0, 80) || "Vaga Manual";
  return {
    url: `manual://telegram/${hash}`,
    description: trimmed,
    title: firstLine,
    company: "Manual / Telegram",
  };
}

export function buildApprovalKeyboard(
  jobId: string,
  hasEmail: boolean,
  appBaseUrl: string
): TelegramInlineButton[][] {
  const base = appBaseUrl.replace(/\/$/, "");
  const rows: TelegramInlineButton[][] = [];
  if (hasEmail) {
    rows.push([{ text: "Aprovar e Enviar E-mail", callback_data: `approve:${jobId}` }]);
  }
  rows.push([
    { text: "Ver/Editar no Site", url: `${base}/jobs/${jobId}` },
    { text: "Descartar", callback_data: `discard:${jobId}` },
  ]);
  return rows;
}

export interface HandleTelegramDependencies {
  telegram: TelegramClient;
  aiProvider: AIProvider;
  store?: TelegramWorkflowStore;
  profile?: ResumeProfile;
  appBaseUrl?: string;
  sendEmailFn?: typeof sendApplicationEmail;
}

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  deps: HandleTelegramDependencies
): Promise<{ handled: boolean; action: string }> {
  const store = deps.store ?? createPrismaTelegramStore();
  const appBaseUrl = deps.appBaseUrl ?? process.env.APP_BASE_URL ?? "http://localhost:3000";
  const sendEmail = deps.sendEmailFn ?? sendApplicationEmail;

  // 1. Human-in-the-loop inline button callbacks
  if (update.callback_query) {
    const query = update.callback_query;
    const chatId = query.message ? String(query.message.chat.id) : "";
    const data = query.data ?? "";

    if (data.startsWith("approve:")) {
      const jobId = data.slice("approve:".length).trim();
      try {
        const sent = await sendEmail(jobId);
        await deps.telegram.answerCallbackQuery({
          callbackQueryId: query.id,
          text: "E-mail enviado com sucesso.",
        });
        if (chatId) {
          await deps.telegram.sendMessage({
            chatId,
            text: `Candidatura enviada para ${sent.recipient}.\nStatus atualizado para: sent\nFollow-up agendado para: ${sent.followUpAt.slice(0, 10)}`,
          });
        }
        return { handled: true, action: "approve_sent" };
      } catch (error) {
        const message =
          error instanceof EmailGuardError
            ? `Bloqueado pela trava de segurança (${error.code}): ${error.message}`
            : error instanceof Error
              ? `Erro ao enviar e-mail: ${error.message}`
              : "Erro inesperado ao enviar e-mail.";
        await deps.telegram.answerCallbackQuery({
          callbackQueryId: query.id,
          text: "Envio bloqueado ou falhou.",
        });
        if (chatId) {
          await deps.telegram.sendMessage({ chatId, text: message });
        }
        return { handled: true, action: "approve_failed" };
      }
    }

    if (data.startsWith("discard:")) {
      const jobId = data.slice("discard:".length).trim();
      await store.discardJob(jobId);
      await deps.telegram.answerCallbackQuery({
        callbackQueryId: query.id,
        text: "Vaga descartada.",
      });
      if (chatId) {
        await deps.telegram.sendMessage({
          chatId,
          text: `Vaga ${jobId} movida para discarded no Kanban.`,
        });
      }
      return { handled: true, action: "discarded" };
    }

    await deps.telegram.answerCallbackQuery({ callbackQueryId: query.id });
    return { handled: false, action: "unknown_callback" };
  }

  // 2. Manual Job Input Flow (link or pasted job description)
  if (update.message?.text) {
    const chatId = String(update.message.chat.id);
    const rawText = update.message.text.trim();
    if (!rawText || rawText === "/start") {
      await deps.telegram.sendMessage({
        chatId,
        text: "Envie um link ou cole a descrição de uma vaga para triagem ATS e geração de currículo modular.",
      });
      return { handled: true, action: "start_help" };
    }

    const modules = await store.getActiveModules();
    if (modules.length === 0) {
      await deps.telegram.sendMessage({
        chatId,
        text: "Nenhum módulo de currículo ativo encontrado em resume_modules.",
      });
      return { handled: true, action: "no_modules" };
    }

    const manual = await resolveManualInput(rawText);
    const curation = await curateResumeForJob(
      {
        jobTitle: manual.title,
        company: manual.company,
        jobDescription: manual.description,
        modules,
        maxPageCharacters: 3200,
      },
      deps.aiProvider
    );

    const moduleById = new Map(modules.map((m) => [m.id, m]));
    const orderedModules = curation.selectedModuleIds
      .map((id) => moduleById.get(id))
      .filter((m): m is ResumeModuleInput => Boolean(m));

    const profile = deps.profile ?? loadDefaultResumeProfile();
    const generatedPdf = await generateAtsResumePdf(profile, orderedModules);

    const { jobId } = await store.saveManualJobAndDraft({
      url: manual.url,
      company: manual.company,
      title: manual.title,
      description: manual.description,
      curation,
      pdfHash: generatedPdf.sha256,
    });

    const strengthsBlock = curation.strengths.map((s) => `- ${s}`).join("\n");
    const gapsBlock =
      curation.gaps.length > 0
        ? curation.gaps.map((g) => `- ${g}`).join("\n")
        : "- Nenhum gap crítico";
    const summaryText = [
      `Triagem concluída — Match ${curation.matchScore}/100`,
      `Tipo: ${curation.applicationType === "email" ? `E-mail (${curation.contactEmail})` : "ATS externo"}`,
      "",
      "Pontos fortes:",
      strengthsBlock,
      "",
      "Gaps:",
      gapsBlock,
    ].join("\n");

    await deps.telegram.sendMessage({
      chatId,
      text: summaryText,
      inlineKeyboard: buildApprovalKeyboard(jobId, Boolean(curation.contactEmail), appBaseUrl),
    });

    await deps.telegram.sendDocument({
      chatId,
      filename: `jobpilot-resume-${jobId.slice(0, 8)}.pdf`,
      buffer: generatedPdf.buffer,
      caption: `Currículo modular ATS (${generatedPdf.pageCount} pág.) pronto para download.`,
    });

    return { handled: true, action: "manual_processed" };
  }

  return { handled: false, action: "ignored" };
}
