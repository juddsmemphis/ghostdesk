import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { appendMemory, createBot, writeBrain } from "./brain";
import { saveChat } from "./db";
import { addConnection } from "./mcp";
import { guideSteps } from "./guide";

const done = (bot: string) => guideSteps(bot).filter((s) => s.done).map((s) => s.id);

test("each first-run step ticks itself when it is really done", () => {
  createBot("guide-1");
  assert.deepEqual(done("guide-1"), []); // a fresh bot, example job in the template does not count

  saveChat("guide-1", [{ id: "1", role: "user", parts: [{ type: "text", text: "hi" }] }]);
  assert.deepEqual(done("guide-1"), ["hello"]);

  appendMemory("guide-1", "Prefers short answers");
  assert.deepEqual(done("guide-1"), ["hello", "remember"]);

  addConnection("guide-1", { name: "Notes", url: "https://notes.example/mcp" });
  assert.deepEqual(done("guide-1"), ["hello", "remember", "app"]);

  writeBrain("guide-1", "ROUTINES.md", "# Routines\n\n## Morning\n- Cron: 0 8 * * 1-5\n- Do: Summarise my notes.\n");
  assert.deepEqual(done("guide-1"), ["hello", "remember", "app", "job"]);
});

test("another bot's progress does not leak across", () => {
  createBot("guide-2");
  assert.deepEqual(done("guide-2"), []);
});
