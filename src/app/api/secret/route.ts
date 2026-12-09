import { botOf, fail } from "@/server/http";
import { declineSecret, submitSecret } from "@/server/secrets";

export const dynamic = "force-dynamic";

/**
 * `?bot=` with `{ toolCallId, value }` (the user typed a code into the chat card) or `{ toolCallId, decline: true }`.
 * The value goes straight into memory and is never stored or echoed back. This is the only way in: it is not part of the chat messages.
 */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const { toolCallId, value, decline } = (await req.json()) as { toolCallId?: string; value?: string; decline?: boolean };
    if (!toolCallId) throw new Error("toolCallId is required");
    if (decline) return Response.json({ ok: declineSecret(bot, toolCallId) });
    if (typeof value !== "string" || !value.trim() || value.length > 200) throw new Error("Type the code (up to 200 characters)");
    if (!submitSecret(bot, toolCallId, value.trim())) throw new Error("The bot is no longer waiting for this. Ask it again.");
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
