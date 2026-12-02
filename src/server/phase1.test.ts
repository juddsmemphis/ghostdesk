import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, lastReply } from "./ask";
import { createBot, listTemplates, readBrain, slugify } from "./brain";
import { loadChat } from "./db";
import { parseRoutines, setRoutinePaused } from "./routines";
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
