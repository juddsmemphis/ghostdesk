import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { fail, botOf } from "@/server/http";
import { getSetting, loadChat, saveChat, setSetting } from "@/server/db";
import { asEffort, defaultModelId, listModels, resolveModel } from "@/server/models";
import { startRun } from "@/server/runner";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  try {
    const bot = botOf(req);
    return Response.json({ ...loadChat(bot), model: getSetting(`model:${bot}`) ?? null, effort: asEffort(getSetting(`effort:${bot}`)) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const { messages, model, effort } = (await req.json()) as { messages: UIMessage[]; model: string; effort?: string };
    const llm = resolveModel(model ?? "");
    // Routines and Telegram approvals reuse the model you chose; the free default is not pinned, so it can move on when a free model is retired.
    setSetting(`model:${bot}`, model === (await defaultModelId()) ? "" : model);
    // Effort only sticks for a model that takes one; any other model clears it, so a leftover setting never rides along.
    const wanted = asEffort(effort);
    const supports = wanted !== "" && ((await listModels()).find((m) => m.id === model)?.effort.includes(wanted) ?? false);
    setSetting(`effort:${bot}`, supports ? wanted : "");
    // shortcut: messages are trusted as sent (single local user); approvals are HMAC-signed. Add validateUIMessages if this is ever exposed.
    return createUIMessageStreamResponse({ stream: await startRun(bot, messages, llm, 0, true) });
  } catch (e) {
    return fail(e);
  }
}

export function DELETE(req: Request) {
  try {
    saveChat(botOf(req), []);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
