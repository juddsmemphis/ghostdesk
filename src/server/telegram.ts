import type { UIMessage } from "ai";
import { toolNameOf } from "./parts";

const token = () => process.env.TELEGRAM_BOT_TOKEN;
const apiBase = () => process.env.TELEGRAM_API_URL || "https://api.telegram.org"; // override exists for tests
export const telegramChatId = () => process.env.TELEGRAM_CHAT_ID;
export const telegramEnabled = () => !!(token() && telegramChatId());

/** Call the Telegram Bot API. Errors never include the URL, which contains the bot token. */
export async function tg(method: string, body: object, timeoutMs = 15_000): Promise<unknown> {
  const res = await fetch(`${apiBase()}/bot${token()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => {
    throw new Error(`Telegram ${method}: network error`);
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? res.status}`);
  return json.result;
}

/** callback_data is "y:<approvalId>" or "n:<approvalId>" (Telegram allows 64 bytes). */
export function parseCallback(data: string): { approved: boolean; approvalId: string } | null {
  const m = /^([yn]):(.{1,62})$/.exec(data);
  return m ? { approved: m[1] === "y", approvalId: m[2] } : null;
}

type Pending = { type: string; state?: string; input?: unknown; approval?: { id: string; isAutomatic?: boolean } };
const g = globalThis as unknown as { __tgSent?: Set<string> };

/** Send every unanswered approval card in these messages to Telegram (once each). No-op unless configured. */
export function notifyPending(bot: string, messages: UIMessage[]) {
  if (!telegramEnabled()) return;
  const sent = (g.__tgSent ??= new Set());
  for (const m of messages) {
    for (const p of m.parts as unknown as Pending[]) {
      const id = p.approval?.id;
      if (p.state !== "approval-requested" || !id || p.approval?.isAutomatic || sent.has(id)) continue;
      const data = `y:${id}`;
      if (Buffer.byteLength(data) > 64) {
        console.error("[telegram] approval id too long for a button, skipped");
        continue;
      }
      sent.add(id);
      const text = `🔐 ${bot} wants to use ${toolNameOf(p)}\n\n${JSON.stringify(p.input ?? {}, null, 2).slice(0, 1500)}`;
      tg("sendMessage", {
        chat_id: telegramChatId(),
        text,
        reply_markup: { inline_keyboard: [[{ text: "✅ Approve", callback_data: data }, { text: "❌ Reject", callback_data: `n:${id}` }]] },
      }).catch((e) => console.error(`[telegram] ${(e as Error).message}`));
    }
  }
}
