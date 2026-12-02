import { ask, lastReply } from "./ask";
import { botExists, DEFAULT_BOT, listBots } from "./brain";
import { getSetting, setSetting } from "./db";
import { answerPending, continueRun } from "./runner";
import { parseCallback, telegramChatId, telegramEnabled, tg } from "./telegram";

type Chat = { id: number };
type Update = {
  update_id: number;
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number; text?: string; chat: Chat } };
  message?: { message_id: number; text?: string; from?: { id: number }; chat: Chat };
};

const g = globalThis as unknown as { __tgPolling?: boolean };

/** Long-polls Telegram for button presses and messages (no public URL needed). Starts once per process, only when configured. */
export function startTelegram() {
  if (!telegramEnabled() || g.__tgPolling) return;
  g.__tgPolling = true;
  console.log("[telegram] bridge on");
  void poll();
}

async function poll() {
  let offset = 0;
  for (;;) {
    try {
      const updates = (await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["callback_query", "message"] }, 40_000)) as Update[];
      for (const u of updates) {
        offset = u.update_id + 1;
        const done = handle(u).catch((e) => console.error(`[telegram] ${(e as Error).message}`));
        if (!u.message) await done; // a chat message starts a model run, which must not block the next poll
      }
    } catch (e) {
      console.error(`[telegram] ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

const send = (chat_id: number | string, text: string) => tg("sendMessage", { chat_id, text: text.slice(0, 4000) });

export async function handle(u: Update) {
  if (u.message) return handleMessage(u.message);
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
  // The continuing model run can take a while; polling must not wait for it. Its answer comes back as a message.
  if (bot) {
    continueRun(bot)
      .then(() => send(me, `${bot}: ${lastReply(bot)}`))
      .catch((e) => console.error(`[telegram] ${(e as Error).message}`));
  }
}

/** Chat with a bot from the phone: plain text goes to the current bot; `/bot <id>` switches, `/bot` lists. */
async function handleMessage(m: NonNullable<Update["message"]>) {
  const me = String(telegramChatId());
  if (String(m.from?.id) !== me || String(m.chat.id) !== me) return; // strangers get silence
  const text = m.text?.trim();
  if (!text) return;

  const cmd = /^\/bot(?:@\w+)?(?:\s+(\S+))?$/.exec(text);
  if (cmd) {
    const id = cmd[1];
    if (!id) return void (await send(me, `Bots: ${listBots().join(", ")}\nTalking to: ${currentBot()}\nSwitch with /bot <id>`));
    if (!botExists(id)) return void (await send(me, `No bot "${id}". Bots: ${listBots().join(", ")}`));
    setSetting("telegram:bot", id);
    return void (await send(me, `Talking to ${id}`));
  }
  const bot = currentBot();
  const reply = await ask(bot, text).catch((e: Error) => `Error: ${e.message}`);
  await send(me, `${bot}: ${reply}`);
}

function currentBot() {
  const saved = getSetting("telegram:bot");
  return saved && botExists(saved) ? saved : DEFAULT_BOT;
}
