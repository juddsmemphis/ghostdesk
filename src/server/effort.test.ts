import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { simulateReadableStream } from "ai";
import { createBot } from "./brain";
import { setSetting } from "./db";
import { asEffort, effortOptions, reasoningOption } from "./models";
import { drain, startRun } from "./runner";

test("asEffort accepts only low, medium, high, on and off", () => {
  assert.equal(asEffort("high"), "high");
  assert.equal(asEffort("medium"), "medium");
  assert.equal(asEffort("on"), "on");
  assert.equal(asEffort("off"), "off");
  assert.equal(asEffort("extreme"), "");
  assert.equal(asEffort(undefined), "");
});

/** A model that remembers the options it was called with. */
function spy() {
  const seen: unknown[] = [];
  const model = new MockLanguageModelV4({
    provider: "openrouter.chat",
    modelId: "vendor/thinker",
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

test("a bot's chosen effort reaches the model as an OpenRouter reasoning option only if that model offers it, and nothing is sent when unset", async () => {
  createBot("eff");
  // As if OpenRouter listed vendor/thinker with high, medium and none (the real catalog is never fetched in tests).
  (globalThis as unknown as { __orCatalog: object }).__orCatalog = { "https://openrouter.ai/api/v1/models": { at: Date.now(), ids: new Set(["vendor/thinker"]), reasoning: new Map([["vendor/thinker", { supported_efforts: ["high", "medium", "none"] }]]) } };
  const none = spy();
  await drain(await startRun("eff", user, none.model));
  assert.equal(none.seen[0] === undefined || JSON.stringify(none.seen[0]) === "{}", true);

  setSetting("effort:eff", "high");
  const high = spy();
  await drain(await startRun("eff", user, high.model));
  assert.deepEqual(high.seen[0], { openrouter: { reasoning: { effort: "high" } } });

  setSetting("effort:eff", "low"); // not one of this model's levels
  const unoffered = spy();
  await drain(await startRun("eff", user, unoffered.model));
  assert.equal(unoffered.seen[0] === undefined || JSON.stringify(unoffered.seen[0]) === "{}", true);

  setSetting("effort:eff", "bogus");
  const bad = spy();
  await drain(await startRun("eff", user, bad.model));
  assert.equal(bad.seen[0] === undefined || JSON.stringify(bad.seen[0]) === "{}", true);
});

test("each model is offered only what it supports: its listed levels, Off if it can be switched off, On/Off when it names no levels", () => {
  // As OpenRouter lists them: Nemotron 3 Ultra names high, medium and none; Gemma 4 and Claude name no levels; GPT 4.1 has no reasoning.
  assert.deepEqual(effortOptions({ supported_efforts: ["high", "medium", "none"], mandatory: false }), ["medium", "high", "off"]);
  assert.deepEqual(effortOptions({ mandatory: false, default_enabled: false } as never), ["on", "off"]);
  assert.deepEqual(effortOptions({ supported_efforts: ["xhigh", "high", "medium", "low", "minimal", "none"] }), ["low", "medium", "high", "off"]);
  assert.deepEqual(effortOptions({ mandatory: true, supported_efforts: ["high"] }), []);
  assert.deepEqual(effortOptions(undefined), []);
});

test("a chosen effort becomes the right OpenRouter option; the default sends nothing", () => {
  assert.equal(reasoningOption(""), undefined);
  assert.deepEqual(reasoningOption("medium"), { reasoning: { effort: "medium" } });
  assert.deepEqual(reasoningOption("off"), { reasoning: { effort: "none" } });
  assert.deepEqual(reasoningOption("on"), { reasoning: { enabled: true, effort: "medium" } });
});
