import { describe, expect, it } from "vitest";
import { z } from "zod";
import { curateResumeForJob, type CurationResult } from "@/lib/ai/curation";
import {
  AIStructuredOutputError,
  createAIProvider,
  parseStructuredJson,
  type AIProvider,
} from "@/lib/ai/provider";

const SampleSchema = z.object({
  score: z.number().int().min(0).max(100),
  tags: z.array(z.string()),
});

describe("parseStructuredJson", () => {
  it("parses valid raw JSON matching schema", () => {
    const result = parseStructuredJson('{"score": 88, "tags": ["ts", "postgres"]}', SampleSchema);
    expect(result).toEqual({ score: 88, tags: ["ts", "postgres"] });
  });

  it("strips markdown json code fences before parsing", () => {
    const raw = '```json\n{"score": 72, "tags": ["next"]}\n```';
    const result = parseStructuredJson(raw, SampleSchema);
    expect(result).toEqual({ score: 72, tags: ["next"] });
  });

  it("throws AIStructuredOutputError on malformed JSON", () => {
    expect(() => parseStructuredJson("{not-json", SampleSchema)).toThrow(AIStructuredOutputError);
  });

  it("throws AIStructuredOutputError when JSON fails Zod validation", () => {
    expect(() => parseStructuredJson('{"score": 150, "tags": []}', SampleSchema)).toThrow(
      AIStructuredOutputError
    );
  });
});

describe("createAIProvider", () => {
  it("selects OpenAI by default and Gemini when AI_PROVIDER=gemini", () => {
    const openai = createAIProvider({ OPENAI_API_KEY: "test-key" });
    expect(openai.name).toBe("openai");

    const gemini = createAIProvider({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "test-key" });
    expect(gemini.name).toBe("gemini");
  });

  it("throws on unsupported AI_PROVIDER", () => {
    expect(() => createAIProvider({ AI_PROVIDER: "unknown" })).toThrow(/Unsupported AI_PROVIDER/);
  });
});

describe("curateResumeForJob", () => {
  const sampleModules = [
    {
      id: "mod-summary",
      type: "summary" as const,
      title: "Senior Backend Engineer",
      contentMd: "Backend engineer with 6 years building TypeScript and PostgreSQL systems.",
      tags: ["typescript", "postgresql"],
    },
    {
      id: "mod-project",
      type: "project" as const,
      title: "JobPilot",
      contentMd: "- Built automated ATS pipeline cutting screening time by 70%.",
      tags: ["nextjs", "python", "ats"],
    },
  ];

  function createMockProvider(response: CurationResult): AIProvider {
    return {
      name: "openai",
      model: "mock-model",
      async generateJson<T>(options: { schema: z.ZodType<T> }): Promise<T> {
        return options.schema.parse(response);
      },
    };
  }

  it("returns validated curation result and deduplicates selectedModuleIds", async () => {
    const provider = createMockProvider({
      matchScore: 91,
      strengths: ["Strong TypeScript + PostgreSQL background"],
      gaps: ["No Kubernetes mention"],
      contactEmail: "hiring@acme.io",
      applicationType: "email",
      selectedModuleIds: ["mod-summary", "mod-project", "mod-summary"],
      pageBudgetNotes: "2 concise modules fit comfortably on 1 page.",
      emailDraft: {
        subject: "Backend Engineer — JobPilot & PostgreSQL",
        body: "Vi a vaga na Acme.\nConstruí o JobPilot em TypeScript/PostgreSQL reduzindo triagem em 70%.\nSegue currículo sob medida em anexo.",
      },
    });

    const result = await curateResumeForJob(
      {
        jobTitle: "Senior Backend Engineer",
        company: "Acme",
        jobDescription:
          "Looking for a Senior Backend Engineer with TypeScript and PostgreSQL. Send resume to hiring@acme.io.",
        modules: sampleModules,
        maxPageCharacters: 3200,
      },
      provider
    );

    expect(result.matchScore).toBe(91);
    expect(result.applicationType).toBe("email");
    expect(result.selectedModuleIds).toEqual(["mod-summary", "mod-project"]);
  });

  it("rejects hallucinated module IDs not present in the catalog", async () => {
    const provider = createMockProvider({
      matchScore: 80,
      strengths: ["Good fit"],
      gaps: [],
      contactEmail: null,
      applicationType: "external_ats",
      selectedModuleIds: ["mod-summary", "hallucinated-id"],
      pageBudgetNotes: "Fits 1 page.",
      emailDraft: {
        subject: "Application",
        body: "Line one.\nLine two.\nLine three with relevant project context.",
      },
    });

    await expect(
      curateResumeForJob(
        {
          jobDescription: "Senior Fullstack Engineer working with Next.js, TypeScript and SQL.",
          modules: sampleModules,
          maxPageCharacters: 3200,
        },
        provider
      )
    ).rejects.toThrow(AIStructuredOutputError);
  });
});
