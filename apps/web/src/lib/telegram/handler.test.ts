import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { AIProvider } from "@/lib/ai/provider";
import type { TelegramClient } from "@/lib/telegram/client";
import { handleTelegramUpdate, type TelegramWorkflowStore } from "@/lib/telegram/handler";
import {
  isAuthorizedChatId,
  isSafePublicUrl,
  verifyTelegramSecretToken,
} from "@/lib/telegram/security";

describe("telegram security helpers", () => {
  it("validates webhook secret token in constant time", () => {
    expect(verifyTelegramSecretToken("super-secret", "super-secret")).toBe(true);
    expect(verifyTelegramSecretToken("wrong", "super-secret")).toBe(false);
    expect(verifyTelegramSecretToken(null, "super-secret")).toBe(false);
  });

  it("authorizes only the configured owner chat_id", () => {
    expect(isAuthorizedChatId(123456, "123456")).toBe(true);
    expect(isAuthorizedChatId("999999", "123456")).toBe(false);
    expect(isAuthorizedChatId(null, "123456")).toBe(false);
  });

  it("blocks private/loopback URLs to prevent SSRF", () => {
    expect(isSafePublicUrl("https://www.linkedin.com/jobs/view/123")).toBe(true);
    expect(isSafePublicUrl("http://127.0.0.1:8080/admin")).toBe(false);
    expect(isSafePublicUrl("http://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafePublicUrl("http://localhost:3000")).toBe(false);
    expect(isSafePublicUrl("file:///etc/passwd")).toBe(false);
  });
});

describe("handleTelegramUpdate", () => {
  const mockAiProvider: AIProvider = {
    name: "openai",
    model: "mock",
    async generateJson<T>(options: { schema: z.ZodType<T> }): Promise<T> {
      return options.schema.parse({
        matchScore: 86,
        strengths: ["Strong Next.js and PostgreSQL experience"],
        gaps: ["No Go experience listed"],
        contactEmail: "jobs@acme.io",
        applicationType: "email",
        selectedModuleIds: ["mod-1"],
        pageBudgetNotes: "Fits on 1 page.",
        emailDraft: {
          subject: "Full-Stack Engineer — JobPilot",
          body: "Vi a vaga na Acme.\nExperiência direta em Next.js e PostgreSQL.\nCurrículo sob medida em anexo.",
        },
      });
    },
  };

  it("processes manual job text, saves to Kanban, sends summary with buttons and ATS PDF", async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const sendDocument = vi.fn().mockResolvedValue(undefined);
    const answerCallbackQuery = vi.fn().mockResolvedValue(undefined);
    const saveManualJobAndDraft = vi.fn().mockResolvedValue({ jobId: "job-abc-123" });

    const telegram: TelegramClient = { sendMessage, sendDocument, answerCallbackQuery };
    const store: TelegramWorkflowStore = {
      async getActiveModules() {
        return [
          {
            id: "mod-1",
            type: "experience",
            title: "Senior Engineer",
            contentMd: "- Built Next.js + PostgreSQL systems reducing latency by 40%.",
            tags: ["nextjs", "postgresql"],
          },
        ];
      },
      saveManualJobAndDraft,
      discardJob: vi.fn().mockResolvedValue(undefined),
    };

    const outcome = await handleTelegramUpdate(
      {
        update_id: 1,
        message: {
          message_id: 10,
          chat: { id: 123456 },
          text: "Senior Full-Stack Engineer at Acme. Next.js, TypeScript, PostgreSQL. Contact jobs@acme.io",
        },
      },
      {
        telegram,
        aiProvider: mockAiProvider,
        store,
        appBaseUrl: "https://jobpilot.app",
        profile: { fullName: "Lucas Ferreira", email: "lucas@example.com" },
      }
    );

    expect(outcome).toEqual({ handled: true, action: "manual_processed" });
    expect(saveManualJobAndDraft).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0]?.[0].inlineKeyboard?.[0]?.[0]?.callback_data).toBe(
      "approve:job-abc-123"
    );
    expect(sendDocument).toHaveBeenCalledTimes(1);
    expect(sendDocument.mock.calls[0]?.[0].buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("handles approve and discard inline callbacks", async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const sendDocument = vi.fn().mockResolvedValue(undefined);
    const answerCallbackQuery = vi.fn().mockResolvedValue(undefined);
    const discardJob = vi.fn().mockResolvedValue(undefined);
    const sendEmailFn = vi.fn().mockResolvedValue({
      jobId: "job-1",
      applicationId: "app-1",
      recipient: "hr@acme.io",
      messageId: "msg-1",
      pdfHash: "a".repeat(64),
      sentAt: "2026-12-04T12:00:00.000Z",
      followUpAt: "2026-12-11T12:00:00.000Z",
    });

    const telegram: TelegramClient = { sendMessage, sendDocument, answerCallbackQuery };
    const store: TelegramWorkflowStore = {
      getActiveModules: vi.fn().mockResolvedValue([]),
      saveManualJobAndDraft: vi.fn(),
      discardJob,
    };

    const approveOutcome = await handleTelegramUpdate(
      {
        update_id: 2,
        callback_query: {
          id: "cb-1",
          data: "approve:job-1",
          message: { chat: { id: 123456 } },
        },
      },
      { telegram, aiProvider: mockAiProvider, store, sendEmailFn }
    );
    expect(approveOutcome).toEqual({ handled: true, action: "approve_sent" });
    expect(sendEmailFn).toHaveBeenCalledWith("job-1");

    const discardOutcome = await handleTelegramUpdate(
      {
        update_id: 3,
        callback_query: {
          id: "cb-2",
          data: "discard:job-2",
          message: { chat: { id: 123456 } },
        },
      },
      { telegram, aiProvider: mockAiProvider, store, sendEmailFn }
    );
    expect(discardOutcome).toEqual({ handled: true, action: "discarded" });
    expect(discardJob).toHaveBeenCalledWith("job-2");
  });
});
