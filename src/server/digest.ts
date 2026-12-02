import cron, { type ScheduledTask } from "node-cron";
import type { UIMessage } from "ai";
import { botName } from "@/components/Ghost";
import { listBots } from "./brain";
import { getSetting, loadChat } from "./db";
import { routineStatus } from "./scheduler";
import { telegramChatId, telegramEnabled, tg } from "./telegram";

/**
 * The nightly digest: one Telegram message a day saying what every bot did. Built from the saved chats and routine
 * runs with no model call, so it costs nothing and cannot make things up.
 */
const DEFAULT_TIME = "21:00";
export const digestTime = () => process.env.DIGEST_TIME ?? getSetting("digest_time") ?? DEFAULT_TIME;

/** "21:00" becomes "0 21 * * *"; "" or "off" means no digest. */
export function digestCron(time: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${Number(m[2])} ${Number(m[1])} * * *`;
}

type Part = { type: string; state?: string };
const textOf = (m: UIMessage) => m.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join(" ").replace(/\s+/g, " ").trim();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The digest text for the day that contains `now` (midnight to now, local time). */
export function buildDigest(now = new Date()): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const lines: string[] = [`GhostDesk digest, ${now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`];
  const runs: string[] = [];

  for (const bot of listBots()) {
    const { messages } = loadChat(bot);
    const pending = messages.flatMap((m) => m.parts as Part[]).find((p) => p.state === "approval-requested");
    const today = messages.filter((m) => messageTime(m) >= start.getTime());
    const name = botName(bot);
    if (pending) lines.push(`• ${name}: waiting for your approval (${pending.type.replace(/^tool-/, "").replace(/_/g, " ")})`);
    else if (today.length === 0) lines.push(`• ${name}: quiet today`);
    else {
      const tools = today.flatMap((m) => (m.parts as Part[]).filter((p) => p.type.startsWith("tool-")).map((p) => p.type.replace(/^tool-/, "")));
      const bits = [plural(today.filter((m) => m.role === "user").length, "message")];
      const count = (t: string) => tools.filter((x) => x === t).length;
      if (count("run_bash")) bits.push(plural(count("run_bash"), "command"));
      if (count("browse_web")) bits.push(plural(count("browse_web"), "page"));
      if (count("remember") + count("share")) bits.push(plural(count("remember") + count("share"), "note"));
      if (count("ask_bot")) bits.push(plural(count("ask_bot"), "question to another bot", "questions to other bots"));
      const last = [...today].reverse().map(textOf).find(Boolean);
      lines.push(`• ${name}: ${bits.join(", ")}${last ? `. Last: "${last.slice(0, 120)}"` : ""}`);
    }
    for (const r of routineStatus(bot).routines) {
      if (r.last && r.last.at >= start.getTime()) runs.push(`${r.name} ${r.last.ok ? "ran" : "failed"} ${new Date(r.last.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`);
    }
  }
  if (runs.length) lines.push(`Routines: ${runs.join(" · ")}`);
  return lines.join("\n");
}

/** Messages are stamped with a save time in db.ts; older ones without it count as not today. */
function messageTime(m: UIMessage): number {
  return (m as { at?: number }).at ?? 0;
}

export async function sendDigest() {
  if (!telegramEnabled()) throw new Error("Telegram is not set up");
  await tg("sendMessage", { chat_id: telegramChatId(), text: buildDigest().slice(0, 4000) });
}

const g = globalThis as unknown as { __digest?: ScheduledTask };

/** (Re)schedule the daily send from the current digest time. Called at startup and when the setting changes. */
export function syncDigest() {
  void g.__digest?.destroy();
  g.__digest = undefined;
  const expr = digestCron(digestTime());
  if (!expr || !telegramEnabled()) return;
  g.__digest = cron.schedule(expr, () => sendDigest().catch((e) => console.error(`[digest] ${(e as Error).message}`)), { timezone: process.env.ROUTINES_TIMEZONE || undefined });
  console.log(`[digest] daily at ${digestTime()}`);
}
