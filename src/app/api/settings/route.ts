import { setSetting } from "@/server/db";
import { fail } from "@/server/http";
import { openrouterKey } from "@/server/models";
import { telegramEnabled } from "@/server/telegram";

export const dynamic = "force-dynamic";

/** What the setup card needs to know. Never returns the key itself. */
export const GET = () =>
  Response.json({ openrouter: !!openrouterKey(), openrouterFromEnv: !!process.env.OPENROUTER_API_KEY, telegram: telegramEnabled() });

/** `{ openrouterKey }` stores the key in the local SQLite settings table (an empty string removes it). */
export async function POST(req: Request) {
  try {
    const { openrouterKey: key } = (await req.json()) as { openrouterKey?: unknown };
    if (typeof key !== "string") throw new Error("openrouterKey must be a string");
    const k = key.trim();
    if (k && k.length < 20) throw new Error("That does not look like an OpenRouter key");
    setSetting("openrouter_key", k);
    return Response.json({ openrouter: !!openrouterKey() });
  } catch (e) {
    return fail(e);
  }
}
