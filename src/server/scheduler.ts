import cron, { type ScheduledTask } from "node-cron";
import { generateId, type LanguageModel, type UIMessage } from "ai";
import { botExists, listBots, readBrain, watchBrain } from "./brain";
import { getSetting, loadChat, mergeChat } from "./db";
import { defaultModelId, resolveModel } from "./models";
import { drain, startRun } from "./runner";
import { describeCron, parseRoutines, type Routine } from "./routines";

/** `waiting`: the run stopped at an approval card and is not finished until the person answers it. */
type Run = { at: number; ok: boolean; error?: string; waiting?: boolean };
type State = { tasks: Map<string, ScheduledTask[]>; running: Set<string>; last: Map<string, Run>; started: boolean };
// On globalThis: Next bundles the startup hook and the API routes separately, and both must see the same schedule.
const g = globalThis as unknown as { __sched?: State };
const state = () => (g.__sched ??= { tasks: new Map(), running: new Set(), last: new Map(), started: false });

const textMsg = (role: "user" | "assistant", text: string): UIMessage => ({ id: generateId(), role, parts: [{ type: "text", text }] });

/** (Re)read a bot's ROUTINES.md and replace its scheduled jobs. */
export function syncBot(bot: string) {
  const s = state();
  for (const t of s.tasks.get(bot) ?? []) void t.destroy();
  s.tasks.delete(bot);
  if (!botExists(bot)) return;
  const { routines, errors } = parseRoutines(readBrain(bot, "ROUTINES.md"));
  for (const e of errors) console.error(`[routines] ${bot}: ${e}`);
  const timezone = process.env.ROUTINES_TIMEZONE || undefined;
  s.tasks.set(
    bot,
    routines.filter((r) => !r.paused).map((r) => cron.schedule(r.cron, () => void runRoutine(bot, r), { timezone, name: `${bot}:${r.name}` })),
  );
}

export function startScheduler() {
  const s = state();
  if (s.started) return;
  s.started = true;
  for (const bot of listBots()) syncBot(bot);
  watchBrain((bot, file) => file === "ROUTINES.md" && syncBot(bot)); // edits on disk or in the web editor reschedule at once
  console.log(`[routines] scheduler on (${[...s.tasks.values()].reduce((n, t) => n + t.length, 0)} routines)`);
}

export const scheduledCount = (bot: string) => state().tasks.get(bot)?.length ?? 0;

/** What the UI shows under ROUTINES.md: parsed live from disk, plus when each one last ran. */
export function routineStatus(bot: string) {
  const { routines, errors } = parseRoutines(readBrain(bot, "ROUTINES.md"));
  return {
    errors,
    routines: routines.map((r) => ({ name: r.name, cron: r.cron, when: describeCron(r.cron), paused: !!r.paused, last: state().last.get(`${bot}:${r.name}`) ?? null })),
  };
}

const hasPendingApproval = (bot: string) => loadChat(bot).messages.some((m) => m.parts.some((p) => (p as { state?: string }).state === "approval-requested"));

/** Run one routine with a fresh context and post the prompt and the result into the bot's chat. */
export async function runRoutine(bot: string, r: Routine, model?: LanguageModel) {
  const s = state();
  const key = `${bot}:${r.name}`;
  if (s.running.has(key)) return; // previous run still going: skip this tick
  if (s.last.get(key)?.waiting && hasPendingApproval(bot)) return; // still waiting on you: do not stack another card on top of it
  s.running.add(key);
  try {
    const user = textMsg("user", `⏰ Routine "${r.name}"\n\n${r.prompt}`);
    mergeChat(bot, [user]); // visible in the chat right away, even if the run fails
    const modelId = model ? "" : r.model || getSetting(`model:${bot}`) || (await defaultModelId());
    if (!model && !modelId) throw new Error("no model available (set OPENROUTER_API_KEY or start Ollama)");
    await drain(await startRun(bot, [user], model ?? resolveModel(modelId!)));
    s.last.set(key, { at: Date.now(), ok: true, waiting: hasPendingApproval(bot) });
  } catch (e) {
    const error = (e as Error).message;
    s.last.set(key, { at: Date.now(), ok: false, error });
    mergeChat(bot, [textMsg("assistant", `Routine "${r.name}" failed: ${error}`)]);
  } finally {
    s.running.delete(key);
  }
}
