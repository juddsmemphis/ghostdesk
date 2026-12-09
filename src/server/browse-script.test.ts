import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { scrubValues } from "./vault";

/** Run the real in-container browser script against a stub browser, feeding the request on stdin like exec() does. */
function run(request: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ghostdesk-"));
  fs.mkdirSync(path.join(dir, "playwright"));
  fs.writeFileSync(
    path.join(dir, "playwright", "index.js"),
    `let url = "about:blank"; const filled = [];
const page = { goto: async (u) => { url = u; }, url: () => url, fill: async (sel, v) => { filled.push(v); }, click: async (sel) => { if (sel === "#away") url = "https://evil.example/phish"; },
  press: async () => {}, locator: () => ({ evaluate: async () => {} }), waitForLoadState: async () => {}, innerText: async () => "page " + filled.join("|"), title: async () => "t" };
exports.chromium = { connectOverCDP: async () => ({ contexts: () => [{ pages: () => [page], newPage: async () => page }] }) };`,
  );
  const src = fs.readFileSync(path.join(process.cwd(), "docker/bot-computer/browse.js"), "utf8");
  const r = spawnSync(process.execPath, ["-e", src], { input: JSON.stringify(request) + "\n", env: { ...process.env, NODE_PATH: dir }, encoding: "utf8", timeout: 20000 });
  fs.rmSync(dir, { recursive: true, force: true });
  return r;
}

test("the browser script reads its request from one stdin line, and fills a Vault value only while on the entry's own site", () => {
  const ok = run({ url: "https://shop.example/login", actions: [{ type: "fill", selector: "#p", value: "s3cret", sites: ["shop.example", "pay.example"] }] });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /page s3cret/); // the value reached the page

  // An approved click that leaves the site: the next Vault fill is refused at the moment of the fill.
  const away = run({ url: "https://shop.example/login", actions: [{ type: "click", selector: "#away" }, { type: "fill", selector: "#p", value: "s3cret", sites: ["shop.example"] }] });
  assert.equal(away.status, 1);
  assert.match(away.stderr, /refused to fill a Vault value on evil.example/);
  assert.ok(!away.stdout.includes("s3cret") && !away.stderr.includes("s3cret"));

  // A fill with no sites (an ordinary value, or a contact entry) is not restricted.
  const plain = run({ url: "https://anywhere.example/", actions: [{ type: "fill", selector: "#q", value: "cats", sites: [] }, { type: "fill", selector: "#q", value: "dogs" }] });
  assert.equal(plain.status, 0, plain.stderr);
});

test("scrubbing handles overlapping values and quotes inside the browser's JSON output", () => {
  assert.equal(scrubValues("user ghost pass ghost2024", ["ghost", "ghost2024"]), "user [vault] pass [vault]"); // the longer value first
  const json = JSON.stringify({ text: 'he said "pa\\ss"' });
  assert.ok(!scrubValues(json, ['he said "pa\\ss"']).includes("pa"));
});
