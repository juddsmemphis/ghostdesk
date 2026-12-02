import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, lastReply } from "./ask";
import { createBot, listTemplates, readBrain, slugify } from "./brain";
import { loadChat } from "./db";
import { addRoutine, describeCron, parseRoutines, removeRoutine, setRoutinePaused } from "./routines";
import { botSummaries } from "./summary";
import { textModel } from "./test-mock";

test("a routine can be paused and resumed by rewriting only its own section", () => {
  const md = `# Routines

\`\`\`
## Morning
- Cron: * * * * *
- Do: example inside a fence, never touched
\`\`\`

## Morning
- Cron: 0 8 * * *
- Do: Summarize.

## Evening
- Cron: 0 20 * * *
- Do: Wrap up.
`;
  const paused = setRoutinePaused(md, "Morning", true)!;
  assert.match(paused, /## Morning\n- Cron: 0 8 \* \* \*\n- Paused: yes\n- Do: Summarize\./);
  assert.match(paused, /\n- Do: example inside a fence, never touched\n/); // the fenced copy is untouched
  const parsed = parseRoutines(paused);
  assert.deepEqual(parsed.routines.map((r) => [r.name, !!r.paused]), [["Morning", true], ["Evening", false]]);

  const resumed = setRoutinePaused(paused, "Morning", false)!;
  assert.equal(resumed, md);
  assert.equal(setRoutinePaused(md, "Nope", true), null);
});

test("the routine form adds and removes sections, and schedules read as words", () => {
  const md = "# Routines\n\nIntro.\n";
  const added = addRoutine(md, { name: "  Morning   summary ", cron: "0 8 * * 1-5", prompt: "Summarize.\n\nThen list priorities.", model: "ollama:llama3.2" });
  assert.equal(added, "# Routines\n\nIntro.\n\n## Morning summary\n- Cron: 0 8 * * 1-5\n- Do: Summarize.\n  Then list priorities.\n- Model: ollama:llama3.2\n");
  const parsed = parseRoutines(added).routines[0];
  assert.equal(parsed.prompt, "Summarize.\nThen list priorities.");
  assert.equal(parsed.model, "ollama:llama3.2");
  assert.throws(() => addRoutine(added, { name: "Morning summary", cron: "0 9 * * *", prompt: "x" }), /already a routine/);
  assert.throws(() => addRoutine(md, { name: "x", cron: "nope", prompt: "x" }), /not a valid schedule/);
  assert.throws(() => addRoutine(md, { name: "x", cron: "0 8 * * *", prompt: "  " }), /what the routine should do/);
  assert.equal(removeRoutine(added, "Morning summary"), md);
  assert.equal(removeRoutine(md, "Nope"), null);

  assert.equal(describeCron("0 8 * * 1-5"), "Weekdays at 08:00");
  assert.equal(describeCron("30 17 * * *"), "Every day at 17:30");
  assert.equal(describeCron("0 9 * * 1"), "Every Monday at 09:00");
  assert.equal(describeCron("0 * * * *"), "Every hour");
  assert.equal(describeCron("*/30 9-17 * * 1-5"), "*/30 9-17 * * 1-5");
});

test("bots are made from a name and a personality template", () => {
  assert.equal(slugify("  Research Bot! "), "research-bot");
  assert.ok(listTemplates().includes("researcher"));
  createBot("scout", "researcher");
  assert.match(readBrain("scout", "SOUL.md"), /researcher/);
  assert.match(readBrain("scout", "MEMORY.md"), /Persistent notes/); // the rest comes from the default template
  assert.throws(() => createBot("x1", "nope"), /Unknown template/);
});

test("ask() talks to a bot headlessly and the rail summary shows the reply", async () => {
  createBot("phone");
  const reply = await ask("phone", "hello from telegram", textModel("hi there"));
  assert.equal(reply, "hi there");
  assert.equal(lastReply("phone"), "hi there");
  const msgs = loadChat("phone").messages;
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant"]);
  const s = botSummaries().find((b) => b.id === "phone")!;
  assert.equal(s.preview, "hi there");
  assert.equal(s.pending, false);
});
