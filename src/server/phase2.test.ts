import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { appendTeam, createBot, readTeam, systemPrompt } from "./brain";
import { mentions } from "./mentions";
import { makeTools, MAX_ASK_DEPTH } from "./tools";

test("TEAM.md is shared: a note one bot shares shows up in every bot's prompt", () => {
  createBot("alpha");
  createBot("beta");
  assert.equal(readTeam(), "");
  assert.ok(!systemPrompt("beta").includes("Team notes"));
  appendTeam("alpha", "the office wifi is on the fridge");
  assert.match(readTeam(), /^- \d{4}-\d{2}-\d{2} alpha: the office wifi is on the fridge\n$/);
  assert.match(systemPrompt("beta"), /Team notes[\s\S]*alpha: the office wifi/);
});

test("ask_bot exists only while the chain is short, and refuses self and unknown bots", async () => {
  createBot("gamma");
  const tools = makeTools("gamma") as unknown as Record<string, { execute?: (i: unknown, o: unknown) => Promise<string> }>;
  assert.ok(tools.ask_bot);
  assert.equal("ask_bot" in makeTools("gamma", MAX_ASK_DEPTH), false);
  const run = (i: object) => tools.ask_bot.execute!(i, {});
  assert.equal(await run({ bot: "gamma", message: "hi" }), "That is you. Ask a different bot.");
  assert.match(await run({ bot: "nobody", message: "hi" }), /^No bot "nobody"/);
  await run({ bot: "nobody", message: "hi" }); // third ask of this run
  assert.match(await run({ bot: "nobody", message: "hi" }), /^Ask limit reached/);
});

test("@mentions in the composer pick out other bots", () => {
  const bots = ["default", "scout", "ledger"];
  assert.deepEqual(mentions("@scout @ledger what is due?", bots), { targets: ["scout", "ledger"], text: "what is due?" });
  assert.deepEqual(mentions("@all status", bots), { targets: bots, text: "status" });
  assert.deepEqual(mentions("plain message", bots), { targets: [], text: "plain message" });
  assert.deepEqual(mentions("@nobody hi", bots), { targets: [], text: "@nobody hi" }); // unknown names stay in the text
});
