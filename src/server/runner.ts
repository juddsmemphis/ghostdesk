import { randomBytes } from "node:crypto";
import { convertToModelMessages, generateId, isStepCount, streamText, toUIMessageStream, type LanguageModel, type UIMessage } from "ai";
import { listBots, readProtocol, requireBot, systemPrompt } from "./brain";
import { getSetting, loadChat, mergeChat, setSetting } from "./db";
import { asEffort, defaultModelId, offeredEffort, reasoningOption, resolveModel } from "./models";
import { notifyPending } from "./telegram";
import { makeTools, toolApproval } from "./tools";
import { knowledgePrompt } from "./knowledge";
import { mcpTools } from "./mcp";
import { vaultPrompt } from "./vault";
import { WEB_RULES } from "./web";

// Signs approvals so a tampered client can't fake one. Stored in SQLite so cards survive restarts.
export function approvalSecret(): string {
  const fromEnv = process.env.TOOL_APPROVAL_SECRET;
  if (fromEnv) return fromEnv;
  let s = getSetting("approval_secret");
  if (!s) setSetting("approval_secret", (s = randomBytes(32).toString("hex")));
  return s;
}

/** The model does not know the date (its training stops earlier), so it searched for old years; say it up front, in this machine's local time. */
export function todayLine(now = new Date()): string {
  const day = now.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  return `Today is ${day} (this machine's local time, ${Intl.DateTimeFormat().resolvedOptions().timeZone}). Treat this as the current date. For "next" or "latest" questions, search with this year, not an earlier one.`;
}

/**
 * Everything the model is told before the conversation, rebuilt from disk every message: the operating protocol
 * first (unless switched off for this bot), then the bot's own files and Team notes, then the house rules. The
 * tool definitions follow all of it.
 */
export function instructionsFor(bot: string): string {
  const protocol = getSetting(`protocol:${bot}`) === "off" ? "" : readProtocol().trim();
  return [todayLine(), protocol, systemPrompt(bot), WEB_RULES, knowledgePrompt(bot), vaultPrompt(bot)].filter(Boolean).join("\n\n---\n\n");
}

/**
 * One model run for a bot: streams UI chunks, and when it ends merges the result into the saved chat and
 * forwards any pending approval cards to Telegram. Used by the chat route, routines and Telegram approvals.
 */
export async function startRun(bot: string, messages: UIMessage[], model: LanguageModel, askDepth = 0, watched = false) {
  const tools = { ...(await mcpTools(bot)), ...makeTools(bot, askDepth, undefined, watched) }; // built-ins win: a server tool may never take a built-in name and its approval rule
  // The bot's saved choice only goes to an OpenRouter model that offers it: a routine or a changed default may run another model.
  const saved = asEffort(getSetting(`effort:${bot}`));
  const effort = saved && typeof model !== "string" && String(model.provider).startsWith("openrouter") && (await offeredEffort(model.modelId)).includes(saved) ? saved : "";
  const result = streamText({
    model,
    instructions: instructionsFor(bot),
    messages: await convertToModelMessages(messages, { tools }),
    tools,
    toolApproval,
    experimental_toolApprovalSecret: approvalSecret(),
    stopWhen: isStepCount(5),
    // The bot's chosen effort rides along for OpenRouter models (other providers ignore options meant for it).
    ...(reasoningOption(effort) ? { providerOptions: { openrouter: reasoningOption(effort)! } } : {}),
  });
  return toUIMessageStream({
    stream: result.stream,
    originalMessages: messages,
    generateMessageId: generateId, // server-assigned ids, so the saved copy and the browser's copy merge cleanly
    onEnd: ({ messages: final }) => {
      mergeChat(bot, final);
      notifyPending(bot, final);
    },
  });
}

/** Consume a run nobody is watching (routine, Telegram approval) so its onEnd save fires. */
export async function drain(stream: ReadableStream) {
  const r = stream.getReader();
  while (!(await r.read()).done);
}

type ToolLike = { state?: string; approval?: { id: string; approved?: boolean } };

/** Mark one pending approval as answered. Returns null when it is not pending (already handled or unknown). */
export function answerApproval(messages: UIMessage[], approvalId: string, approved: boolean): UIMessage[] | null {
  let hit = false;
  const next = messages.map((m) => ({
    ...m,
    parts: m.parts.map((p) => {
      const t = p as unknown as ToolLike;
      if (t.state !== "approval-requested" || t.approval?.id !== approvalId) return p;
      hit = true;
      return { ...p, state: "approval-responded", approval: { ...t.approval, approved } } as typeof p;
    }),
  }));
  return hit ? next : null;
}

/** Answer a pending approval from outside the browser (Telegram). Returns the bot it belonged to, or null if nothing is pending with that id. */
export function answerPending(approvalId: string, approved: boolean): string | null {
  for (const bot of listBots()) {
    const next = answerApproval(loadChat(bot).messages, approvalId, approved);
    if (!next) continue;
    mergeChat(bot, next); // saved immediately, so a second tap sees "already handled"
    return bot;
  }
  return null;
}

/** Let a bot carry on from its saved chat after an approval was answered (the model last used for it, else the default). */
export async function continueRun(bot: string) {
  const modelId = getSetting(`model:${bot}`) || (await defaultModelId());
  if (!modelId) throw new Error("No model available: add an OpenRouter key in GhostDesk or start Ollama");
  await drain(await startRun(requireBot(bot), loadChat(bot).messages, resolveModel(modelId)));
}
