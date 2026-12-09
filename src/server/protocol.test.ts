import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { createBot, readProtocol, writeProtocol } from "./brain";
import { setSetting } from "./db";
import { instructionsFor, todayLine } from "./runner";

test("the operating protocol is seeded, read first by every bot, editable, and switchable per bot", () => {
  createBot("proto");
  const seeded = readProtocol();
  assert.match(seeded, /^# Operating protocol/);
  assert.ok(seeded.length < 6000, `protocol is ${seeded.length} chars; keep it short, it rides in every prompt`);
  const prompt = instructionsFor("proto");
  assert.ok(prompt.startsWith("Today is ") && prompt.indexOf("# Operating protocol") < 400, "the date line, then the protocol, come first");
  assert.ok(prompt.indexOf("# Operating protocol") < prompt.indexOf("# Soul"), "protocol comes before the bot's own Soul");
  // Edits apply to the next prompt.
  writeProtocol(`${seeded}\n## House rule\n- Always sign off with the date.\n`);
  assert.match(instructionsFor("proto"), /Always sign off with the date/);
  // Off for one bot only.
  setSetting("protocol:proto", "off");
  assert.ok(!instructionsFor("proto").includes("# Operating protocol"));
  createBot("other");
  assert.ok(instructionsFor("other").includes("# Operating protocol"));
  setSetting("protocol:proto", "");
  assert.ok(instructionsFor("proto").includes("# Operating protocol"));
});

test("every bot is told today's date first, so it does not search for old years", () => {
  const line = todayLine(new Date(2026, 11, 9, 12));
  assert.match(line, /Wednesday, December 9, 2026/);
  assert.ok(instructionsFor("proto").startsWith("Today is "));
});
