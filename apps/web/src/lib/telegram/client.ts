export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface TelegramClient {
  sendMessage(options: {
    chatId: string;
    text: string;
    inlineKeyboard?: TelegramInlineButton[][];
  }): Promise<void>;
  sendDocument(options: {
    chatId: string;
    filename: string;
    buffer: Buffer;
    caption?: string;
  }): Promise<void>;
  answerCallbackQuery(options: { callbackQueryId: string; text?: string }): Promise<void>;
}

export class FetchTelegramClient implements TelegramClient {
  private readonly baseUrl: string;

  constructor(botToken: string) {
    if (!botToken) {
      throw new Error("TELEGRAM_BOT_TOKEN is required.");
    }
    this.baseUrl = `https://api.telegram.org/bot${botToken}`;
  }

  async sendMessage(options: {
    chatId: string;
    text: string;
    inlineKeyboard?: TelegramInlineButton[][];
  }): Promise<void> {
    const body: Record<string, unknown> = {
      chat_id: options.chatId,
      text: options.text,
    };
    if (options.inlineKeyboard && options.inlineKeyboard.length > 0) {
      body.reply_markup = { inline_keyboard: options.inlineKeyboard };
    }

    const res = await fetch(`${this.baseUrl}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Telegram sendMessage failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  async sendDocument(options: {
    chatId: string;
    filename: string;
    buffer: Buffer;
    caption?: string;
  }): Promise<void> {
    const formData = new FormData();
    formData.append("chat_id", options.chatId);
    if (options.caption) {
      formData.append("caption", options.caption);
    }
    const blob = new Blob([new Uint8Array(options.buffer)], { type: "application/pdf" });
    formData.append("document", blob, options.filename);

    const res = await fetch(`${this.baseUrl}/sendDocument`, {
      method: "POST",
      body: formData,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Telegram sendDocument failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  async answerCallbackQuery(options: { callbackQueryId: string; text?: string }): Promise<void> {
    const res = await fetch(`${this.baseUrl}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: options.callbackQueryId,
        text: options.text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(
        `Telegram answerCallbackQuery failed (${res.status}): ${errText.slice(0, 200)}`
      );
    }
  }
}
