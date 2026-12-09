import { readBrain } from "./brain";
import { loadChat } from "./db";
import { listConnections } from "./mcp";
import { parseRoutines } from "./routines";

export type GuideStep = { id: "hello" | "remember" | "app" | "job"; done: boolean };

/** The first-run checklist, worked out from what really exists, so a step ticks itself when the person does it (in the chat, a file, or Telegram). */
export function guideSteps(bot: string): GuideStep[] {
  const said = loadChat(bot).messages.some((m) => m.role === "user");
  const remembered = /^\s*[-*]\s+\S/m.test(readBrain(bot, "MEMORY.md"));
  const app = listConnections(bot).length > 0;
  const job = parseRoutines(readBrain(bot, "ROUTINES.md")).routines.length > 0;
  return [
    { id: "hello", done: said },
    { id: "remember", done: remembered },
    { id: "app", done: app },
    { id: "job", done: job },
  ];
}
