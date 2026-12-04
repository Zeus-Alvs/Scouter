import { describe, expect, it, vi } from "vitest";
import {
  EmailGuardError,
  assertEmailSendGuards,
  sendApplicationEmail,
  type EmailTransport,
  type SendApplicationStore,
} from "@/lib/email/mailer";

describe("assertEmailSendGuards", () => {
  it("blocks when recipient email is missing", () => {
    expect(() =>
      assertEmailSendGuards({
        recipientEmail: null,
        company: "Acme",
        sentTodayCount: 0,
        dailyLimit: 15,
        alreadySentToEmailOrCompany: false,
      })
    ).toThrow(EmailGuardError);
  });

  it("blocks when daily send limit is reached", () => {
    expect(() =>
      assertEmailSendGuards({
        recipientEmail: "hr@acme.io",
        company: "Acme",
        sentTodayCount: 15,
        dailyLimit: 15,
        alreadySentToEmailOrCompany: false,
      })
    ).toThrow(/Daily email limit reached/);
  });

  it("blocks duplicate sends to the same email or company", () => {
    expect(() =>
      assertEmailSendGuards({
        recipientEmail: "hr@acme.io",
        company: "Acme",
        sentTodayCount: 2,
        dailyLimit: 15,
        alreadySentToEmailOrCompany: true,
      })
    ).toThrow(/Blocked duplicate send/);
  });
});

describe("sendApplicationEmail", () => {
  it("attaches generated ATS PDF, updates status to sent, and schedules follow_up_at +7 days", async () => {
    const markSent = vi.fn().mockResolvedValue(undefined);
    const sendMail = vi.fn().mockResolvedValue({ messageId: "<msg-123@smtp>" });

    const store: SendApplicationStore = {
      async getJobWithDraft(jobId) {
        return {
          job: {
            id: jobId,
            company: "Acme Corp",
            title: "Senior Engineer",
            contactEmail: "hiring@acme.io",
            status: "approved",
          },
          application: {
            id: "app-1",
            selectedModuleIds: ["mod-1"],
            emailSubject: "Senior Engineer — Lucas",
            emailBody: "Resumo direto de 3 linhas.",
            sentAt: null,
          },
        };
      },
      async getModulesByIds() {
        return [
          {
            id: "mod-1",
            type: "experience",
            title: "TechCorp — Senior Engineer",
            contentMd: "- Cut API latency by 45%.",
            tags: ["typescript"],
          },
        ];
      },
      async countSentSince() {
        return 3;
      },
      async hasSentToEmailOrCompany() {
        return false;
      },
      markSent,
    };

    const transport: EmailTransport = { sendMail };
    const fixedNow = new Date("2026-12-04T12:00:00.000Z");

    const result = await sendApplicationEmail("job-1", {
      store,
      transport,
      dailyLimit: 15,
      emailFrom: "Lucas <lucas@example.com>",
      profile: {
        fullName: "Lucas Ferreira",
        email: "lucas@example.com",
      },
      now: fixedNow,
    });

    expect(result.recipient).toBe("hiring@acme.io");
    expect(result.followUpAt).toBe("2026-12-11T12:00:00.000Z");
    expect(result.pdfHash).toMatch(/^[a-f0-9]{64}$/);

    expect(sendMail).toHaveBeenCalledTimes(1);
    const sentMsg = sendMail.mock.calls[0]?.[0];
    expect(sentMsg.attachments[0].contentType).toBe("application/pdf");
    expect(sentMsg.attachments[0].content.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    expect(markSent).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "job-1",
        applicationId: "app-1",
        sentAt: fixedNow,
        followUpAt: new Date("2026-12-11T12:00:00.000Z"),
      })
    );
  });
});
