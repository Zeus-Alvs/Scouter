import { z } from "zod";

export type AIProviderName = "openai" | "gemini";

export interface GenerateJsonOptions<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
}

export interface AIProvider {
  readonly name: AIProviderName;
  readonly model: string;
  generateJson<T>(options: GenerateJsonOptions<T>): Promise<T>;
}

export class AIStructuredOutputError extends Error {
  readonly rawOutput: string;

  constructor(message: string, rawOutput: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AIStructuredOutputError";
    this.rawOutput = rawOutput;
  }
}

export class AIProviderHttpError extends Error {
  readonly status: number;
  readonly provider: AIProviderName;

  constructor(provider: AIProviderName, status: number, body: string) {
    super(`${provider} API error (HTTP ${status}): ${body.slice(0, 300)}`);
    this.name = "AIProviderHttpError";
    this.status = status;
    this.provider = provider;
  }
}

function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fencedMatch?.[1]?.trim() ?? trimmed;
}

export function parseStructuredJson<T>(rawText: string, schema: z.ZodType<T>): T {
  const cleaned = stripJsonCodeFences(rawText);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (error) {
    throw new AIStructuredOutputError("Model output is not valid JSON.", rawText, { cause: error });
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new AIStructuredOutputError(`Model JSON failed schema validation: ${details}`, rawText, {
      cause: result.error,
    });
  }

  return result.data;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  provider: AIProviderName,
  maxRetries = 3,
  baseDelayMs = 400
): Promise<Response> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, init);
      if (response.ok) {
        return response;
      }

      const retryable = response.status === 429 || response.status >= 500;
      const body = await response.text();
      if (!retryable || attempt === maxRetries) {
        throw new AIProviderHttpError(provider, response.status, body);
      }

      await sleep(baseDelayMs * 2 ** attempt);
    } catch (error) {
      if (error instanceof AIProviderHttpError) {
        throw error;
      }
      lastError = error;
      if (attempt === maxRetries) {
        throw error;
      }
      await sleep(baseDelayMs * 2 ** attempt);
    }
  }

  throw lastError;
}

interface OpenAIChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

export class OpenAIProvider implements AIProvider {
  readonly name: AIProviderName = "openai";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(options: { apiKey: string; model?: string; baseUrl?: string }) {
    if (!options.apiKey) {
      throw new Error("OPENAI_API_KEY is required for OpenAIProvider.");
    }
    this.apiKey = options.apiKey;
    this.model = options.model ?? "gpt-4o-mini";
    this.baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  }

  async generateJson<T>(options: GenerateJsonOptions<T>): Promise<T> {
    const response = await fetchWithRetry(
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: options.temperature ?? 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: options.systemPrompt },
            { role: "user", content: options.userPrompt },
          ],
        }),
      },
      this.name
    );

    const payload = (await response.json()) as OpenAIChatCompletionResponse;
    const rawContent = payload.choices?.[0]?.message?.content;
    if (!rawContent) {
      throw new AIStructuredOutputError("OpenAI returned an empty message content.", "");
    }

    return parseStructuredJson(rawContent, options.schema);
  }
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

export class GeminiProvider implements AIProvider {
  readonly name: AIProviderName = "gemini";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(options: { apiKey: string; model?: string; baseUrl?: string }) {
    if (!options.apiKey) {
      throw new Error("GEMINI_API_KEY is required for GeminiProvider.");
    }
    this.apiKey = options.apiKey;
    this.model = options.model ?? "gemini-2.5-flash";
    this.baseUrl = (options.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(
      /\/$/,
      ""
    );
  }

  async generateJson<T>(options: GenerateJsonOptions<T>): Promise<T> {
    const endpoint = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`;
    const response = await fetchWithRetry(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: options.systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: options.userPrompt }],
            },
          ],
          generationConfig: {
            temperature: options.temperature ?? 0.2,
            responseMimeType: "application/json",
          },
        }),
      },
      this.name
    );

    const payload = (await response.json()) as GeminiGenerateContentResponse;
    const rawContent = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim();

    if (!rawContent) {
      throw new AIStructuredOutputError("Gemini returned an empty response.", "");
    }

    return parseStructuredJson(rawContent, options.schema);
  }
}

export function createAIProvider(
  env: Record<string, string | undefined> = process.env
): AIProvider {
  const rawProvider = (env.AI_PROVIDER ?? "openai").trim().toLowerCase();

  if (rawProvider === "gemini") {
    return new GeminiProvider({
      apiKey: env.GEMINI_API_KEY ?? "",
      model: env.AI_MODEL || "gemini-2.5-flash",
    });
  }

  if (rawProvider === "openai") {
    return new OpenAIProvider({
      apiKey: env.OPENAI_API_KEY ?? "",
      model: env.AI_MODEL || "gpt-4o-mini",
    });
  }

  throw new Error(`Unsupported AI_PROVIDER "${rawProvider}". Expected "openai" or "gemini".`);
}
