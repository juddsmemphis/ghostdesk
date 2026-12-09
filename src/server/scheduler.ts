import cron, { type ScheduledTask } from "node-cron";
import { generateId, type LanguageModel, type UIMessage } from "ai";
import { botExists, listBots, readBrain, watchBrain } from "./brain";
import { getSetting, loadChat, mergeChat } from "./db";
import { defaultModelId, resolveModel } from "./models";
import { drain, startRun } from "./runner";
import { describeCron, parseRoutines, type Routine } from "./routines";

/** `waitingOn`: ids of the approval cards this run itself stopped at; it is not finished until the person answers them. */
type Run = { at: number; ok: boolean; error?: string; waitingOn?: string[] };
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

/** The last run of a routine, with whether it is still waiting on its own approval card. */
function lastRun(bot: string, name: string) {
  const r = state().last.get(`${bot}:${name}`);
  return r ? { at: r.at, ok: r.ok, error: r.error, waiting: stillWaiting(bot, r) } : null;
}

/** What the UI shows under ROUTINES.md: parsed live from disk, plus when each one last ran. */
export function routineStatus(bot: string) {
  const { routines, errors } = parseRoutines(readBrain(bot, "ROUTINES.md"));
  return {
    errors,
    routines: routines.map((r) => ({ name: r.name, cron: r.cron, when: describeCron(r.cron), paused: !!r.paused, last: lastRun(bot, r.name) })),
  };
}

/** Ids of every approval card in the bot's chat that is still unanswered. */
const pendingApprovals = (bot: string) =>
  new Set(
    loadChat(bot).messages.flatMap((m) =>
      m.parts.map((p) => p as { state?: string; approval?: { id?: string } }).filter((p) => p.state === "approval-requested" && p.approval?.id).map((p) => p.approval!.id!),
    ),
  );
const stillWaiting = (bot: string, r?: Run) => {
  const pending = pendingApprovals(bot);
  return !!r?.waitingOn?.some((id) => pending.has(id));
};

/** Run one routine with a fresh context and post the prompt and the result into the bot's chat. */
export async function runRoutine(bot: string, r: Routine, model?: LanguageModel) {
  const s = state();
  const key = `${bot}:${r.name}`;
  if (s.running.has(key)) return; // previous run still going: skip this tick
  if (stillWaiting(bot, s.last.get(key))) return; // its own card is still unanswered: do not stack another on top of it
  s.running.add(key);
  try {
    const user = textMsg("user", `⏰ Routine "${r.name}"\n\n${r.prompt}`);
    mergeChat(bot, [user]); // visible in the chat right away, even if the run fails
    const before = pendingApprovals(bot);
    const modelId = model ? "" : r.model || getSetting(`model:${bot}`) || (await defaultModelId());
    if (!model && !modelId) throw new Error("no model available (set OPENROUTER_API_KEY or start Ollama)");
    await drain(await startRun(bot, [user], model ?? resolveModel(modelId!)));
    s.last.set(key, { at: Date.now(), ok: true, waitingOn: [...pendingApprovals(bot)].filter((id) => !before.has(id)) });
  } catch (e) {
    const error = (e as Error).message;
    s.last.set(key, { at: Date.now(), ok: false, error });
    mergeChat(bot, [textMsg("assistant", `Routine "${r.name}" failed: ${error}`)]);
  } finally {
    s.running.delete(key);
  }
}
