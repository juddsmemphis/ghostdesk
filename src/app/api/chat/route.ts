import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { fail, botOf } from "@/server/http";
import { getSetting, loadChat, saveChat, setSetting } from "@/server/db";
import { defaultModelId, resolveModel } from "@/server/models";
import { startRun } from "@/server/runner";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  try {
    const bot = botOf(req);
    return Response.json({ ...loadChat(bot), model: getSetting(`model:${bot}`) ?? null });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const { messages, model } = (await req.json()) as { messages: UIMessage[]; model: string };
    const llm = resolveModel(model ?? "");
    // Routines and Telegram approvals reuse the model you chose; the free default is not pinned, so it can move on when a free model is retired.
    setSetting(`model:${bot}`, model === (await defaultModelId()) ? "" : model);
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
