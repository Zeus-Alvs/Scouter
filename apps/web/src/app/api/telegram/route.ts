import { NextResponse } from "next/server";
import { createAIProvider } from "@/lib/ai/provider";
import { FetchTelegramClient } from "@/lib/telegram/client";
import {
  TelegramUpdateSchema,
  extractChatIdFromUpdate,
  handleTelegramUpdate,
} from "@/lib/telegram/handler";
import { isAuthorizedChatId, verifyTelegramSecretToken } from "@/lib/telegram/security";

export async function POST(request: Request) {
  const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyTelegramSecretToken(secretHeader, process.env.TELEGRAM_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Unauthorized webhook secret." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = TelegramUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Telegram update format.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const chatId = extractChatIdFromUpdate(parsed.data);
  if (!isAuthorizedChatId(chatId, process.env.TELEGRAM_ALLOWED_CHAT_ID)) {
    return NextResponse.json({ error: "Forbidden chat_id." }, { status: 403 });
  }

  try {
    const telegram = new FetchTelegramClient(process.env.TELEGRAM_BOT_TOKEN ?? "");
    const aiProvider = createAIProvider();
    const outcome = await handleTelegramUpdate(parsed.data, { telegram, aiProvider });
    return NextResponse.json({ ok: true, ...outcome }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Telegram webhook processing failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
