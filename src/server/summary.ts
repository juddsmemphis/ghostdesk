import type { UIMessage } from "ai";
import { listBots } from "./brain";
import { loadChat } from "./db";
import { isToolPart, toolNameOf } from "./parts";

export type BotSummary = { id: string; updatedAt: number; preview: string; pending: boolean };

const textOf = (m: UIMessage) =>
  m.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join(" ").replace(/[*`#]/g, "").replace(/\s+/g, " ").trim(); // plain text for the list: no markdown marks

/** What the bot rail shows for each bot: its latest line and whether it is waiting on an approval. */
export function botSummaries(): BotSummary[] {
  return listBots().map((id) => {
    const { messages, updatedAt } = loadChat(id);
    const last = messages.at(-1);
    const pending = messages.some((m) => m.parts.some((p) => (p as { state?: string }).state === "approval-requested"));
    const toolPart = last?.parts.find(isToolPart);
    const tool = toolPart && toolNameOf(toolPart);
    const preview = last ? textOf(last) || (tool ? `Used ${tool}` : "") : "";
    return { id, updatedAt, pending, preview: preview.slice(0, 140) };
  });
}
