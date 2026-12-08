import { addHook, listHooks, removeHook } from "@/server/hooks";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";

/** `?bot=`: this bot's triggers, without secrets. */
export function GET(req: Request) {
  try {
    return Response.json({ hooks: listHooks(botOf(req)) });
  } catch (e) {
    return fail(e);
  }
}

/** `{ name, prompt }`: creates a trigger and returns it once with its `url` path (the only time the secret is shown). */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const { name, prompt } = (await req.json()) as { name?: unknown; prompt?: unknown };
    const hook = addHook(bot, name, prompt);
    return Response.json({ id: hook.id, url: `/api/hooks/${hook.id}?key=${hook.secret}`, hooks: listHooks(bot) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const bot = botOf(req);
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new Error("id is required");
    removeHook(bot, id);
    return Response.json({ hooks: listHooks(bot) });
  } catch (e) {
    return fail(e);
  }
}
