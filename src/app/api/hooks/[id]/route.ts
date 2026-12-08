import { findHook, fireHook } from "@/server/hooks";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/**
 * The webhook itself: POST anything here with `?key=<secret>` (or an `X-Hook-Key` header) and the bot handles it.
 * Answers at once with 202; the run continues in the background and lands in the bot's chat (and Telegram).
 * A wrong id or key is a plain 404, so the URL cannot be probed.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const url = new URL(req.url);
  const hook = findHook(id, url.searchParams.get("key") ?? req.headers.get("x-hook-key"));
  if (!hook) return new Response("Not found", { status: 404 });
  const payload = (await req.text().catch(() => "")).slice(0, 100_000);
  fireHook(hook, payload).catch((e) => console.error(`[hooks] ${hook.name}: ${(e as Error).message}`));
  return Response.json({ ok: true, bot: hook.bot }, { status: 202 });
}
