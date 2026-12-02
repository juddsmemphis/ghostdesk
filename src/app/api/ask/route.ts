import { ask } from "@/server/ask";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";

/** `{ text }` to `?bot=`: a one-shot message from outside that bot's chat (an @mention from another bot's composer). */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const { text } = (await req.json()) as { text?: unknown };
    if (typeof text !== "string" || !text.trim()) throw new Error("text is required");
    if (text.length > 4000) throw new Error("text is too long (4000 characters max)");
    return Response.json({ reply: await ask(bot, text) });
  } catch (e) {
    return fail(e);
  }
}
