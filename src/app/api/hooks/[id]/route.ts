import { findHook, fireHook, MAX_PENDING, pendingFires } from "@/server/hooks";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/**
 * The webhook itself: POST anything here with an `X-Hook-Key` header (or `?key=` when the sender cannot set
 * headers) and the bot handles it. Answers at once with 202; the run continues in the background and lands in
 * the bot's chat (and Telegram). A wrong id or key is a plain 404, so the address cannot be probed.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const url = new URL(req.url);
  const hook = findHook(id, req.headers.get("x-hook-key") ?? url.searchParams.get("key"));
  if (!hook) return new Response("Not found", { status: 404 });
  if (pendingFires(hook.id) >= MAX_PENDING) return Response.json({ error: "busy" }, { status: 429 });
  const payload = (await req.text().catch(() => "")).slice(0, 100_000);
  fireHook(hook, payload).catch((e) => console.error(`[hooks] ${hook.name}: ${(e as Error).message}`));
  return Response.json({ ok: true, bot: hook.bot }, { status: 202 });
}
