import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { simulateReadableStream } from "ai";
import { createBot } from "./brain";
import { setSetting } from "./db";
import { asEffort } from "./models";
import { drain, startRun } from "./runner";

test("asEffort accepts only low, medium and high", () => {
  assert.equal(asEffort("high"), "high");
  assert.equal(asEffort("medium"), "medium");
  assert.equal(asEffort("extreme"), "");
  assert.equal(asEffort(undefined), "");
});

/** A model that remembers the options it was called with. */
function spy() {
  const seen: unknown[] = [];
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      seen.push((options as { providerOptions?: unknown }).providerOptions);
      const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
      const chunks = [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "hi" }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: undefined }, logprobs: undefined, usage }];
      return { stream: simulateReadableStream({ chunks: chunks as never }) };
    },
  });
  return { model, seen };
}
const user = [{ id: "u", role: "user" as const, parts: [{ type: "text" as const, text: "hello" }] }];

test("a bot's chosen effort reaches the model as an OpenRouter reasoning option, and nothing is sent when unset", async () => {
  createBot("eff");
  const none = spy();
  await drain(await startRun("eff", user, none.model));
  assert.equal(none.seen[0] === undefined || JSON.stringify(none.seen[0]) === "{}", true);

  setSetting("effort:eff", "high");
  const high = spy();
  await drain(await startRun("eff", user, high.model));
  assert.deepEqual(high.seen[0], { openrouter: { reasoning: { effort: "high" } } });

  setSetting("effort:eff", "bogus");
  const bad = spy();
  await drain(await startRun("eff", user, bad.model));
  assert.equal(bad.seen[0] === undefined || JSON.stringify(bad.seen[0]) === "{}", true);
});
