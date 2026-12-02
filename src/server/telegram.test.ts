import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, mock, test } from "node:test";
import type { UIMessage } from "ai";
import { createBot } from "./brain";
import { loadChat, mergeChat } from "./db";
import { notifyPending } from "./telegram";
import { handle } from "./telegram-bridge";

// A stand-in for api.telegram.org that records every call.
const calls: { method: string; body: Record<string, unknown> }[] = [];
let server: http.Server;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls.push({ method: req.url!.split("/").pop()!, body: JSON.parse(raw || "{}") });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, result: {} }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.TELEGRAM_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "42";
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const sent = (method: string) => calls.filter((c) => c.method === method);
const settle = () => new Promise((r) => setTimeout(r, 100));
const pending = (id: string): UIMessage =>
  ({ id: "m-" + id, role: "assistant", parts: [{ type: "tool-run_bash", toolCallId: "c-" + id, state: "approval-requested", input: { command: "rm -rf x" }, approval: { id } }] }) as unknown as UIMessage;
const approvalState = (bot: string) => (loadChat(bot).messages[0].parts[0] as unknown as { state: string; approval: { approved?: boolean } });
const press = (data: string, from = 42, chat = 42) => ({
  update_id: 1,
  callback_query: { id: "q", data, from: { id: from }, message: { message_id: 7, text: "card", chat: { id: chat } } },
});

test("a pending approval is sent to Telegram once, with Approve and Reject buttons", async () => {
  notifyPending("default", [pending("apNotify")]);
  notifyPending("default", [pending("apNotify")]); // same card again: not re-sent
  await settle();
  const msgs = sent("sendMessage");
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].body.chat_id, "42");
  assert.match(String(msgs[0].body.text), /default wants to use run_bash[\s\S]*rm -rf x/);
  const keys = (msgs[0].body.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard[0];
  assert.deepEqual(keys.map((k) => k.callback_data), ["y:apNotify", "n:apNotify"]);
});

test("a text message from the phone goes to the current bot; strangers are ignored", async () => {
  calls.length = 0;
  const msg = (text: string, from = 42) => ({ update_id: 2, message: { message_id: 9, text, from: { id: from }, chat: { id: from } } });
  await handle(msg("hi", 7));
  assert.equal(sent("sendMessage").length, 0);
  await handle(msg("/bot"));
  assert.match(String(sent("sendMessage")[0].body.text), /Bots: default/);
  await handle(msg("/bot nope"));
  assert.match(String(sent("sendMessage")[1].body.text), /No bot "nope"/);
  await handle(msg("hello")); // no model configured in tests: the error comes back as the reply
  assert.match(String(sent("sendMessage")[2].body.text), /^default: Error: No model available/);
});

test("pressing Approve answers the saved approval; a stranger or a second tap changes nothing", async () => {
  mock.method(console, "error", () => {}); // the follow-up run has no model configured and logs that
  createBot("tgbot");
  mergeChat("tgbot", [pending("apHandle")]);
  calls.length = 0;

  await handle(press("y:apHandle", 99, 99)); // not the configured chat
  assert.equal(approvalState("tgbot").state, "approval-requested");
  assert.equal(sent("answerCallbackQuery")[0].body.text, "Not allowed");

  await handle(press("y:apHandle"));
  assert.equal(approvalState("tgbot").state, "approval-responded");
  assert.equal(approvalState("tgbot").approval.approved, true);
  assert.equal(sent("answerCallbackQuery")[1].body.text, "✅ Approved");
  assert.match(String(sent("editMessageText")[0].body.text), /✅ Approved$/);

  await handle(press("n:apHandle")); // second tap, conflicting answer
  assert.equal(approvalState("tgbot").approval.approved, true);
  assert.equal(sent("answerCallbackQuery")[2].body.text, "Already handled");
  mock.restoreAll();
});
