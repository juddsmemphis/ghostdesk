import { setSetting } from "@/server/db";
import { digestCron, digestTime, sendDigest, syncDigest } from "@/server/digest";
import { fail } from "@/server/http";
import { openrouterKey } from "@/server/models";
import { telegramEnabled } from "@/server/telegram";

export const dynamic = "force-dynamic";

/** What the setup card and Settings need to know. Never returns the key itself. */
export const GET = () =>
  Response.json({
    openrouter: !!openrouterKey(),
    openrouterFromEnv: !!process.env.OPENROUTER_API_KEY,
    telegram: telegramEnabled(),
    digestTime: digestTime(),
    digestFromEnv: process.env.DIGEST_TIME !== undefined,
  });

/**
 * `{ openrouterKey }` stores the key in the local SQLite settings table (an empty string removes it);
 * `{ digestTime }` sets the nightly digest time ("HH:MM", or "" for off); `{ sendDigest: true }` sends one now.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { openrouterKey?: unknown; digestTime?: unknown; sendDigest?: unknown };
    if (typeof body.openrouterKey === "string") {
      const k = body.openrouterKey.trim();
      if (k && k.length < 20) throw new Error("That does not look like an OpenRouter key");
      setSetting("openrouter_key", k);
    }
    if (typeof body.digestTime === "string") {
      const t = body.digestTime.trim();
      if (t && !digestCron(t)) throw new Error("Use a time like 21:00");
      setSetting("digest_time", t);
      syncDigest();
    }
    if (body.sendDigest === true) await sendDigest();
    return Response.json({ openrouter: !!openrouterKey(), digestTime: digestTime() });
  } catch (e) {
    return fail(e);
  }
}
