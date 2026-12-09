import { generateId, type LanguageModel, type UIMessage } from "ai";
import { requireBot } from "./brain";
import { getSetting, loadChat, mergeChat } from "./db";
import { defaultModelId, resolveModel } from "./models";
import { drain, startRun } from "./runner";

const textOf = (m: UIMessage) =>
  m.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("\n").trim();

/** The bot's latest reply as text, with a note when it is waiting on an approval. */
export function lastReply(bot: string): string {
  const reply = loadChat(bot).messages.at(-1);
  if (!reply || reply.role !== "assistant") return "(no reply)";
  const pending = reply.parts.some((p) => (p as { state?: string }).state === "approval-requested");
  const text = textOf(reply);
  return pending ? `${text}\n\n(waiting for your approval)`.trim() : text || "(done)";
}

/**
 * Send one message to a bot from outside the browser (Telegram, another bot) and wait for the reply.
 * It is stored in the bot's chat like any other message, with the full history as context.
 */
export async function ask(bot: string, text: string, model?: LanguageModel, askDepth = 0): Promise<string> {
  requireBot(bot);
  const user: UIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }] };
  mergeChat(bot, [user]);
  const modelId = model ? "" : (getSetting(`model:${bot}`) ?? (await defaultModelId()));
  if (!model && !modelId) throw new Error("No model available: add an OpenRouter key in GhostDesk or start Ollama");
  await drain(await startRun(bot, loadChat(bot).messages, model ?? resolveModel(modelId!), askDepth));
  return lastReply(bot);
}
