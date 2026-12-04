import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "@/lib/db";
import { generateAtsResumePdf } from "@/lib/resume/pdf";
import { loadDefaultResumeProfile } from "@/lib/resume/profile";
import type { ResumeProfile } from "@/lib/resume/template";

export type EmailGuardCode = "MISSING_RECIPIENT" | "DAILY_LIMIT_REACHED" | "DUPLICATE_RECIPIENT";

export class EmailGuardError extends Error {
  readonly code: EmailGuardCode;

  constructor(code: EmailGuardCode, message: string) {
    super(message);
    this.name = "EmailGuardError";
    this.code = code;
  }
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  attachments: EmailAttachment[];
}

export interface EmailTransport {
  sendMail(message: EmailMessage): Promise<{ messageId: string }>;
}

export class SmtpEmailTransport implements EmailTransport {
  private readonly transporter: Transporter;

  constructor(env: Record<string, string | undefined> = process.env) {
    const host = env.SMTP_HOST;
    const port = Number(env.SMTP_PORT || "465");
    const secure = (env.SMTP_SECURE ?? "true").toLowerCase() !== "false";
    const user = env.SMTP_USER;
    const pass = env.SMTP_PASS;

    if (!host || !user || !pass) {
      throw new Error("SMTP_HOST, SMTP_USER, and SMTP_PASS must be configured to send emails.");
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
  }

  async sendMail(message: EmailMessage): Promise<{ messageId: string }> {
    const info = await this.transporter.sendMail({
      from: message.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      attachments: message.attachments.map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: att.contentType,
      })),
    });

    return { messageId: info.messageId };
  }
}

export interface EmailGuardCheckInput {
  recipientEmail: string | null | undefined;
  company: string;
  sentTodayCount: number;
  dailyLimit: number;
  alreadySentToEmailOrCompany: boolean;
}

export function assertEmailSendGuards(input: EmailGuardCheckInput): void {
  const email = input.recipientEmail?.trim();
  if (!email) {
    throw new EmailGuardError(
      "MISSING_RECIPIENT",
      "Job does not have a valid contact_email configured."
    );
  }

  if (input.sentTodayCount >= input.dailyLimit) {
    throw new EmailGuardError(
      "DAILY_LIMIT_REACHED",
      `Daily email limit reached (${input.sentTodayCount}/${input.dailyLimit}).`
    );
  }

  if (input.alreadySentToEmailOrCompany) {
    throw new EmailGuardError(
      "DUPLICATE_RECIPIENT",
      `Blocked duplicate send: an application was already sent to ${email} or company "${input.company}".`
    );
  }
}

export function getStartOfUtcDay(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function computeFollowUpDate(sentAt: Date, days = 7): Date {
  return new Date(sentAt.getTime() + days * 24 * 60 * 60 * 1000);
}

function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "resume"
  );
}

export interface SendApplicationStore {
  getJobWithDraft(jobId: string): Promise<{
    job: {
      id: string;
      company: string;
      title: string;
      contactEmail: string | null;
      status: string;
    };
    application: {
      id: string;
      selectedModuleIds: string[];
      emailSubject: string;
      emailBody: string;
      sentAt: Date | null;
    } | null;
  } | null>;
  getModulesByIds(ids: string[]): Promise<
    Array<{
      id: string;
      type: "summary" | "experience" | "project" | "education" | "skill_group";
      title: string;
      contentMd: string;
      tags: string[];
    }>
  >;
  countSentSince(since: Date): Promise<number>;
  hasSentToEmailOrCompany(email: string, company: string, excludeJobId: string): Promise<boolean>;
  markSent(input: {
    jobId: string;
    applicationId: string;
    pdfHash: string;
    sentAt: Date;
    followUpAt: Date;
  }): Promise<void>;
}

export function createPrismaSendApplicationStore(): SendApplicationStore {
  return {
    async getJobWithDraft(jobId) {
      const job = await prisma.job.findUnique({
        where: { id: jobId },
        include: {
          applications: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      });
      if (!job) {
        return null;
      }
      const app = job.applications[0] ?? null;
      return {
        job: {
          id: job.id,
          company: job.company,
          title: job.title,
          contactEmail: job.contactEmail,
          status: job.status,
        },
        application: app
          ? {
              id: app.id,
              selectedModuleIds: app.selectedModuleIds,
              emailSubject: app.emailSubject,
              emailBody: app.emailBody,
              sentAt: app.sentAt,
            }
          : null,
      };
    },

    async getModulesByIds(ids) {
      const rows =
        ids.length > 0
          ? await prisma.resumeModule.findMany({ where: { id: { in: ids } } })
          : await prisma.resumeModule.findMany({
              where: { isActive: true },
              orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            });

      if (ids.length === 0) {
        return rows.map((r) => ({
          id: r.id,
          type: r.type,
          title: r.title,
          contentMd: r.contentMd,
          tags: r.tags,
        }));
      }

      const byId = new Map(rows.map((r) => [r.id, r]));
      return ids
        .map((id) => byId.get(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r))
        .map((r) => ({
          id: r.id,
          type: r.type,
          title: r.title,
          contentMd: r.contentMd,
          tags: r.tags,
        }));
    },

    async countSentSince(since) {
      return prisma.application.count({
        where: { sentAt: { gte: since } },
      });
    },

    async hasSentToEmailOrCompany(email, company, excludeJobId) {
      const existing = await prisma.application.findFirst({
        where: {
          sentAt: { not: null },
          job: {
            id: { not: excludeJobId },
            OR: [
              { contactEmail: { equals: email, mode: "insensitive" } },
              { company: { equals: company, mode: "insensitive" } },
            ],
          },
        },
        select: { id: true },
      });
      return existing !== null;
    },

    async markSent(input) {
      await prisma.$transaction([
        prisma.job.update({
          where: { id: input.jobId },
          data: { status: "sent" },
        }),
        prisma.application.update({
          where: { id: input.applicationId },
          data: {
            pdfHash: input.pdfHash,
            sentAt: input.sentAt,
            followUpAt: input.followUpAt,
          },
        }),
      ]);
    },
  };
}

export interface SendApplicationResult {
  jobId: string;
  applicationId: string;
  recipient: string;
  messageId: string;
  pdfHash: string;
  sentAt: string;
  followUpAt: string;
}

export async function sendApplicationEmail(
  jobId: string,
  options?: {
    store?: SendApplicationStore;
    transport?: EmailTransport;
    profile?: ResumeProfile;
    dailyLimit?: number;
    emailFrom?: string;
    now?: Date;
  }
): Promise<SendApplicationResult> {
  const store = options?.store ?? createPrismaSendApplicationStore();
  const now = options?.now ?? new Date();
  const dailyLimit =
    options?.dailyLimit ?? Math.max(1, Number(process.env.EMAIL_DAILY_LIMIT || "15"));
  const emailFrom = options?.emailFrom ?? (process.env.EMAIL_FROM || process.env.SMTP_USER || "");

  const record = await store.getJobWithDraft(jobId);
  if (!record || !record.application) {
    throw new Error(`No job/application draft found for jobId=${jobId}.`);
  }

  if (record.application.sentAt || record.job.status === "sent") {
    throw new EmailGuardError(
      "DUPLICATE_RECIPIENT",
      `Application for job ${jobId} was already sent.`
    );
  }

  const recipient = record.job.contactEmail?.trim() ?? "";
  const [sentTodayCount, alreadySent] = await Promise.all([
    store.countSentSince(getStartOfUtcDay(now)),
    recipient
      ? store.hasSentToEmailOrCompany(recipient, record.job.company, record.job.id)
      : Promise.resolve(false),
  ]);

  assertEmailSendGuards({
    recipientEmail: recipient,
    company: record.job.company,
    sentTodayCount,
    dailyLimit,
    alreadySentToEmailOrCompany: alreadySent,
  });

  const modules = await store.getModulesByIds(record.application.selectedModuleIds);
  if (modules.length === 0) {
    throw new Error("Cannot generate ATS PDF attachment: no resume modules found.");
  }

  const profile = options?.profile ?? loadDefaultResumeProfile();
  const generatedPdf = await generateAtsResumePdf(profile, modules);
  const transport = options?.transport ?? new SmtpEmailTransport();

  const filename = `resume-${slugifyFilename(profile.fullName)}-${slugifyFilename(record.job.company)}.pdf`;
  const { messageId } = await transport.sendMail({
    from: emailFrom || profile.email,
    to: recipient,
    subject: record.application.emailSubject,
    text: record.application.emailBody,
    attachments: [
      {
        filename,
        content: generatedPdf.buffer,
        contentType: "application/pdf",
      },
    ],
  });

  const followUpAt = computeFollowUpDate(now, 7);
  await store.markSent({
    jobId: record.job.id,
    applicationId: record.application.id,
    pdfHash: generatedPdf.sha256,
    sentAt: now,
    followUpAt,
  });

  return {
    jobId: record.job.id,
    applicationId: record.application.id,
    recipient,
    messageId,
    pdfHash: generatedPdf.sha256,
    sentAt: now.toISOString(),
    followUpAt: followUpAt.toISOString(),
  };
}
