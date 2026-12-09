import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { statusLine } from "../components/status";
import { friendlyModelName } from "./models";

test("model ids become names a person can read", () => {
  assert.equal(friendlyModelName("nvidia/nemotron-3-ultra-550b-a55b:free"), "Nemotron 3 Ultra");
  assert.equal(friendlyModelName("openrouter:anthropic/claude-sonnet-4.5"), "Claude Sonnet 4.5");
  assert.equal(friendlyModelName("openrouter/auto"), "Auto (picks for you)");
  assert.equal(friendlyModelName("openrouter:openrouter/free"), "Any free model (picks for you)");
  assert.equal(friendlyModelName("openai/gpt-4.1"), "GPT 4.1");
  assert.equal(friendlyModelName("google/gemma-4-31b-it:free"), "Gemma 4");
  assert.equal(friendlyModelName("google/gemini-3.1-flash-lite"), "Gemini 3.1 Flash Lite");
  assert.equal(friendlyModelName("llama3.2:3b"), "Llama3.2:3b"); // a local tag with no vendor part stays recognisable
});

test("the status line says whether anything needs the person", () => {
  const base = { approvals: 0, needsCode: false, busy: false, computer: "off" };
  assert.deepEqual(statusLine(base), { text: "All good · computer resting", needsYou: false });
  assert.equal(statusLine({ ...base, busy: true, computer: "awake" }).text, "Working… · computer awake");
  assert.deepEqual(statusLine({ ...base, approvals: 1 }), { text: "Needs you: 1 approval · computer resting", needsYou: true });
  assert.equal(statusLine({ ...base, approvals: 2, needsCode: true, computer: "building" }).text, "Needs you: 2 approvals and a code · computer waking up");
  assert.equal(statusLine({ ...base, computer: "nodocker" }).text, "All good · computer unavailable (Docker is off)");
  assert.equal(statusLine({ ...base, needsCode: true, busy: true }).text, "Needs you: a code · computer resting"); // needing you beats working
});
