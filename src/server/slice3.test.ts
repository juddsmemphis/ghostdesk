import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { UIMessage } from "ai";
import { appendMemory, botDir, createBot, listBots, readBrain, writeBrain } from "./brain";
import { loadChat, mergeChat, mergeMessages } from "./db";
import { addRoutine, parseRoutines } from "./routines";
import { answerApproval } from "./runner";
import { routineStatus, runRoutine, scheduledCount, syncBot } from "./scheduler";
import { parseCallback } from "./telegram";
import { rememberModel, textModel } from "./test-mock";

const msg = (id: string, text: string, role: "user" | "assistant" = "user"): UIMessage => ({ id, role, parts: [{ type: "text", text }] });

test("test-env keeps tests out of the repo", () => {
  assert.ok(!path.resolve(process.env.BOTS_DIR!).startsWith(process.cwd() + path.sep));
  assert.ok(!path.resolve(process.env.DATABASE_PATH!).startsWith(process.cwd() + path.sep));
});

test("ROUTINES.md parsing", () => {
  const md = `# Routines
Some intro text.

\`\`\`
## Example
- Cron: * * * * *
- Do: this is inside a code fence and must be ignored
\`\`\`

## Morning
- Cron: 0 8 * * 1-5
- Do: Summarize the notes.
  Then list priorities.
- Model: ollama:llama3.2

## Bad cron
- Cron: not a cron
- Do: x

## No prompt
- Cron: 0 9 * * *

## Just notes
Plain prose, no fields.
`;
  const { routines, errors } = parseRoutines(md);
  assert.equal(routines.length, 1);
  assert.deepEqual(routines[0], { name: "Morning", cron: "0 8 * * 1-5", prompt: "Summarize the notes.\nThen list priorities.", model: "ollama:llama3.2" });
  assert.equal(errors.length, 2);
  assert.match(errors.join("\n"), /Bad cron.*invalid cron/);
  assert.match(errors.join("\n"), /No prompt.*missing "- Do:"/);
});

test("chat merge keeps a routine result that the browser has not seen", () => {
  const stored = [msg("a", "hi"), msg("r1", "routine said"), msg("a2", "old answer", "assistant")];
  const fromBrowser = [msg("a", "hi"), msg("a2", "new answer", "assistant"), msg("b", "next question")];
  const merged = mergeMessages(stored, fromBrowser);
  assert.deepEqual(merged.map((m) => m.id), ["a", "r1", "a2", "b"]);
  assert.equal((merged[2].parts[0] as { text: string }).text, "new answer");
});

test("bots are isolated and ids are validated", () => {
  assert.deepEqual(listBots(), ["default"]);
  createBot("alpha");
  createBot("beta-2");
  assert.deepEqual(listBots(), ["default", "alpha", "beta-2"]);
  assert.throws(() => createBot("alpha"), /already exists/);
  for (const bad of ["../x", "A", "a/b", "", "x".repeat(33), ".hidden"]) assert.throws(() => botDir(bad), /Invalid bot id/, bad);

  writeBrain("alpha", "SOUL.md", "I am alpha");
  appendMemory("alpha", "alpha secret");
  assert.match(readBrain("alpha", "MEMORY.md"), /alpha secret/);
  assert.doesNotMatch(readBrain("beta-2", "MEMORY.md"), /alpha secret/);
  assert.doesNotMatch(readBrain("default", "MEMORY.md"), /alpha secret/);
  assert.equal(readBrain("beta-2", "SOUL.md").includes("I am alpha"), false);
  assert.ok(fs.statSync(path.join(botDir("alpha"), "workspace")).isDirectory());
  assert.throws(() => readBrain("ghost", "SOUL.md"), /Unknown bot/);
});

test("answerApproval marks only the pending approval", () => {
  const pending = (id: string, state = "approval-requested") =>
    ({ id: "m" + id, role: "assistant", parts: [{ type: "tool-remember", toolCallId: "c" + id, state, input: {}, approval: { id } }] }) as unknown as UIMessage;
  const chat = [pending("ap1"), pending("ap2", "output-available")];
  const next = answerApproval(chat, "ap1", true)!;
  const part = next[0].parts[0] as unknown as { state: string; approval: { approved: boolean } };
  assert.equal(part.state, "approval-responded");
  assert.equal(part.approval.approved, true);
  assert.equal(answerApproval(next, "ap1", true), null, "second answer finds nothing pending");
  assert.equal(answerApproval(chat, "ap2", true), null, "already executed");
  assert.equal(answerApproval(chat, "nope", true), null);
});

test("Telegram callback data", () => {
  assert.deepEqual(parseCallback("y:abc123"), { approved: true, approvalId: "abc123" });
  assert.deepEqual(parseCallback("n:abc123"), { approved: false, approvalId: "abc123" });
  for (const bad of ["", "x:abc", "y:", "abc", "y:" + "a".repeat(63)]) assert.equal(parseCallback(bad), null, bad);
});

test("scheduler registers valid routines, drops them when removed, and reports bad ones", () => {
  createBot("sched");
  writeBrain("sched", "ROUTINES.md", "## A\n- Cron: 0 8 * * *\n- Do: one\n\n## B\n- Cron: */5 * * * *\n- Do: two\n\n## C\n- Cron: nope\n- Do: three\n");
  syncBot("sched");
  assert.equal(scheduledCount("sched"), 2);
  const status = routineStatus("sched");
  assert.deepEqual(status.routines.map((r) => r.name), ["A", "B"]);
  assert.equal(status.errors.length, 1);
  writeBrain("sched", "ROUTINES.md", "# none\n");
  syncBot("sched");
  assert.equal(scheduledCount("sched"), 0); // also lets the test process exit
});

test("a routine posts its prompt and the answer into the chat, and failures are posted too", async () => {
  createBot("runner");
  await runRoutine("runner", { name: "Daily", cron: "0 8 * * *", prompt: "say hello" }, textModel("hello from the routine"));
  const texts = loadChat("runner").messages.map((m) => m.parts.map((p) => (p as { text?: string }).text ?? "").join(""));
  assert.equal(texts.length, 2);
  assert.match(texts[0], /Routine "Daily"[\s\S]*say hello/);
  assert.equal(texts[1], "hello from the routine");
  assert.equal(routineStatus("runner").routines.length, 0);

  await runRoutine("runner", { name: "Broken", cron: "0 8 * * *", prompt: "x", model: "nope:x" });
  const last = loadChat("runner").messages.at(-1)!;
  assert.equal(last.role, "assistant");
  assert.match((last.parts[0] as { text: string }).text, /Routine "Broken" failed: Unknown model/);
});

test("a routine stopped at an approval card says so, and does not stack another card on top of it", async () => {
  createBot("waiter");
  const r = { name: "Needs you", cron: "0 8 * * *", prompt: "remember something" };
  await runRoutine("waiter", r, rememberModel());
  writeBrain("waiter", "ROUTINES.md", addRoutine("# Routines\n", r));// so the run record shows in the status
  assert.equal(routineStatus("waiter").routines[0].last?.waiting, true);
  const before = loadChat("waiter").messages.length;
  await runRoutine("waiter", r, rememberModel()); // the card is still unanswered: skipped
  assert.equal(loadChat("waiter").messages.length, before);
});

test("an unrelated pending approval does not make a routine look waiting or block it", async () => {
  createBot("bystander");
  mergeChat("bystander", [{ id: "old", role: "assistant", parts: [{ type: "tool-remember", toolCallId: "x", state: "approval-requested", input: {}, approval: { id: "someone-else" } }] } as unknown as UIMessage]);
  const r = { name: "Clean", cron: "0 8 * * *", prompt: "say hi" };
  writeBrain("bystander", "ROUTINES.md", addRoutine("# Routines\n", r));
  await runRoutine("bystander", r, textModel("hi"));
  assert.equal(routineStatus("bystander").routines[0].last?.waiting, false);
  const before = loadChat("bystander").messages.length;
  await runRoutine("bystander", r, textModel("hi again")); // not blocked by the other card
  assert.ok(loadChat("bystander").messages.length > before);
});
