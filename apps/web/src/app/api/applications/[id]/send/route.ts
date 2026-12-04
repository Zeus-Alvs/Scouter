import { NextResponse } from "next/server";
import { EmailGuardError, sendApplicationEmail } from "@/lib/email/mailer";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const result = await sendApplicationEmail(id);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof EmailGuardError) {
      const status = error.code === "DAILY_LIMIT_REACHED" ? 429 : 409;
      return NextResponse.json({ error: error.message, code: error.code }, { status });
    }
    const message = error instanceof Error ? error.message : "Failed to send application email.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
