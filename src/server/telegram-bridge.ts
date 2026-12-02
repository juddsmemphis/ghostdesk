import { answerPending, continueRun } from "./runner";
import { parseCallback, telegramChatId, telegramEnabled, tg } from "./telegram";

type Update = {
  update_id: number;
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number; text?: string; chat: { id: number } } };
};

const g = globalThis as unknown as { __tgPolling?: boolean };

/** Long-polls Telegram for button presses (no public URL needed). Starts once per process, only when configured. */
export function startTelegram() {
  if (!telegramEnabled() || g.__tgPolling) return;
  g.__tgPolling = true;
  console.log("[telegram] approval bridge on");
  void poll();
}

async function poll() {
  let offset = 0;
  for (;;) {
    try {
      const updates = (await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["callback_query"] }, 40_000)) as Update[];
      for (const u of updates) {
        offset = u.update_id + 1;
        await handle(u).catch((e) => console.error(`[telegram] ${(e as Error).message}`));
      }
    } catch (e) {
      console.error(`[telegram] ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

export async function handle(u: Update) {
  const cb = u.callback_query;
  if (!cb) return;
  // Only the configured private chat may approve. Anyone else who finds the bot is ignored.
  const me = String(telegramChatId());
  if (String(cb.from.id) !== me || String(cb.message?.chat.id) !== me) {
    await tg("answerCallbackQuery", { callback_query_id: cb.id, text: "Not allowed" });
    return;
  }
  const parsed = cb.data ? parseCallback(cb.data) : null;
  if (!parsed) return void (await tg("answerCallbackQuery", { callback_query_id: cb.id }));

  const bot = answerPending(parsed.approvalId, parsed.approved);
  const label = !bot ? "Already handled" : parsed.approved ? "✅ Approved" : "❌ Rejected";
  await tg("answerCallbackQuery", { callback_query_id: cb.id, text: label });
  if (cb.message) {
    await tg("editMessageText", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${cb.message.text ?? ""}\n\n${label}` }).catch(() => {});
  }
  // The continuing model run can take a while; polling must not wait for it.
  if (bot) continueRun(bot).catch((e) => console.error(`[telegram] ${(e as Error).message}`));
}
