import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { webRuns, type ToolPart } from "../components/ToolCard";
import { WEB_RULES } from "./web";
import { MAX_SEARCHES_PER_RUN, makeTools } from "./tools";

const part = (type: string): ToolPart => ({ type, toolCallId: type + Math.random(), state: "output-available" });

test("two or more back-to-back web look-ups fold into one run; a single one, or other tools in between, do not", () => {
  const parts = [part("tool-web_search"), part("tool-web_search"), part("tool-web_read"), { type: "text" } as ToolPart, part("tool-web_read"), part("tool-remember"), part("tool-web_search"), part("tool-web_read")];
  const { starts, covered } = webRuns(parts);
  assert.deepEqual([...starts.keys()], [0, 6]);
  assert.equal(starts.get(0)!.length, 3);
  assert.equal(starts.get(6)!.length, 2);
  assert.deepEqual([...covered].sort(), [0, 1, 2, 6, 7]); // the lone read at index 4 stays its own card
});

test("look-ups made in different steps still fold: step markers and reasoning between them do not break a run, text does", () => {
  const parts = [{ type: "step-start" }, part("tool-web_search"), { type: "step-start" }, part("tool-web_read"), { type: "reasoning" }, { type: "step-start" }, part("tool-web_read"), { type: "step-start" }, { type: "text" }, part("tool-web_search")] as ToolPart[];
  const { starts, covered } = webRuns(parts);
  assert.deepEqual([...starts.keys()], [1]);
  assert.equal(starts.get(1)!.length, 3);
  assert.deepEqual([...covered].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]); // the lone search after the text stays a card
});

test("the standing web rule asks for one search and one or two pages, not a pile of searches", () => {
  assert.match(WEB_RULES, /one search/i);
  assert.match(WEB_RULES, /never repeat a search/i);
});

test("a reply may run only so many web searches; the next one is refused with a nudge to read a page or answer", async () => {
  const tools = makeTools("limit-bot", 0, undefined, false, { n: MAX_SEARCHES_PER_RUN }); // as if the allowed searches were already used
  const out = await (tools.web_search as unknown as { execute: (i: { query: string }, c: object) => Promise<string> }).execute({ query: "anything" }, {});
  assert.match(out, /Search limit reached/);
  assert.match(out, /web_read/);
});
