import { timingSafeEqual } from "node:crypto";

export function verifyTelegramSecretToken(
  receivedToken: string | null | undefined,
  expectedSecret: string | null | undefined
): boolean {
  if (!receivedToken || !expectedSecret) {
    return false;
  }

  const receivedBuf = Buffer.from(receivedToken, "utf8");
  const expectedBuf = Buffer.from(expectedSecret, "utf8");
  if (receivedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(receivedBuf, expectedBuf);
}

export function isAuthorizedChatId(
  chatId: string | number | null | undefined,
  allowedChatId: string | null | undefined
): boolean {
  if (chatId === null || chatId === undefined || !allowedChatId?.trim()) {
    return false;
  }
  return String(chatId).trim() === allowedChatId.trim();
}

const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
];

/**
 * Basic SSRF guard for user-supplied job URLs fetched by the Telegram manual flow.
 */
export function isSafePublicUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }

  return !PRIVATE_IPV4_PATTERNS.some((pattern) => pattern.test(host));
}
