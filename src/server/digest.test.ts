import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { UIMessage } from "ai";
import { createBot } from "./brain";
import { mergeChat } from "./db";
import { buildDigest, digestCron } from "./digest";

const msg = (id: string, role: "user" | "assistant", text: string, extra: object[] = []): UIMessage =>
  ({ id, role, parts: [{ type: "text", text }, ...extra] }) as unknown as UIMessage;

test("digest time parsing", () => {
  assert.equal(digestCron("21:00"), "0 21 * * *");
  assert.equal(digestCron("7:05"), "5 7 * * *");
  assert.equal(digestCron(""), null);
  assert.equal(digestCron("off"), null);
  assert.equal(digestCron("25:00"), null);
});

test("the digest says what each bot did today, built from the saved chats", () => {
  createBot("busy");
  createBot("stuck");
  createBot("idle");
  mergeChat("busy", [
    msg("b1", "user", "check the disk"),
    msg("b2", "assistant", "", [{ type: "tool-run_bash", state: "output-available", input: { command: "df" }, output: "ok" }]),
    msg("b3", "assistant", "Plenty of room left."),
  ]);
  mergeChat("stuck", [msg("s1", "assistant", "", [{ type: "tool-browse_web", state: "approval-requested", approval: { id: "x" } }])]);
  const text = buildDigest();
  assert.match(text, /^GhostDesk digest, /);
  assert.match(text, /• Busy: 1 message, 1 command\. Last: "Plenty of room left\."/);
  assert.match(text, /• Stuck: waiting for your approval \(browse web\)/);
  assert.match(text, /• Idle: quiet today/);
  assert.ok(!text.includes("Routines:"));
});
