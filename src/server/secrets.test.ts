import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { clearSecrets, declineSecret, requestSecret, resolveSecretRefs, settleSecrets, submitSecret } from "./secrets";
import { browseNeedsApproval, makeTools } from "./tools";
import { scrubValues } from "./vault";

const fill = (id: string) => [{ type: "fill", selector: "#code", value: `secret:${id}` }];
const idOf = (reply: string) => /secret:([0-9a-f]{12})/.exec(reply)![1];

test("a typed secret reaches the bot as a handle, works once, only for its bot, and only on its site", async () => {
  clearSecrets();
  const waiting = requestSecret("a", "call1", { label: "the code", site: "github.com" });
  assert.equal(submitSecret("a", "call2", "000000"), false); // nothing is waiting under that call
  assert.equal(submitSecret("b", "call1", "000000"), false); // nor for another bot
  assert.equal(submitSecret("a", "call1", "123456"), true);
  const id = (await waiting)!;
  assert.match(id, /^[0-9a-f]{12}$/);
  assert.ok(!id.includes("123456"));

  assert.throws(() => resolveSecretRefs("b", "https://github.com/sessions", fill(id)), /expired or was already used/); // another bot
  assert.throws(() => resolveSecretRefs("a", "https://evil.example/", fill(id)), /is for github.com/); // wrong site; the refusal does not burn it
  assert.throws(() => resolveSecretRefs("a", "https://github.com/", [{ type: "press", value: `secret:${id}` }]), /only be used in a fill/);
  const r = resolveSecretRefs("a", "https://www.github.com/sessions/two-factor", fill(id));
  assert.deepEqual(r.values, ["123456"]);
  assert.equal(r.actions[0].value, "123456");
  settleSecrets(r.used, true); // the browser step completed, so it is used up
  assert.deepEqual((r.actions[0] as { sites?: string[] }).sites, ["github.com"]); // the browser re-checks the page at fill time
  assert.throws(() => resolveSecretRefs("a", "https://github.com/", fill(id)), /expired or was already used/); // one use
  assert.equal(scrubValues("code 123456 entered", r.values), "code [vault] entered");
});

test("declining, giving up, aborting and expiry all end the wait without a value", async () => {
  clearSecrets();
  const d = requestSecret("a", "c1", { label: "x" });
  assert.equal(declineSecret("a", "c1"), true);
  assert.equal(await d, null);
  assert.equal(await requestSecret("a", "c2", { label: "x" }, { waitMs: 20 }), null); // nobody answers
  assert.equal(submitSecret("a", "c2", "late"), false);
  const ac = new AbortController();
  const p = requestSecret("a", "c3", { label: "x" }, { signal: ac.signal });
  ac.abort();
  assert.equal(await p, null);
  // A secret typed but not used before it expires is gone.
  const w = requestSecret("a", "c4", { label: "x" });
  submitSecret("a", "c4", "999999", 10);
  const id = (await w)!;
  await new Promise((r) => setTimeout(r, 30));
  assert.throws(() => resolveSecretRefs("a", "https://x.example/", fill(id)), /expired/);
});

test("the ask_secret tool only exists in a watched chat, never returns the value, and the fill asks for approval", async () => {
  clearSecrets();
  assert.ok(!("ask_secret" in makeTools("a")));
  assert.ok(!("ask_secret" in makeTools("a", 0, undefined, false)));
  const tool = makeTools("a", 0, undefined, true).ask_secret!;
  const run = (tool.execute as unknown as (i: unknown, c: unknown) => Promise<string>)({ label: "texted code", site: "https://www.Example.com/login" }, { toolCallId: "t1" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(submitSecret("a", "t1", "424242"), true);
  const reply = await run;
  assert.ok(!reply.includes("424242"));
  const r = resolveSecretRefs("a", "https://example.com/verify", fill(idOf(reply)));
  assert.deepEqual(r.values, ["424242"]); // the site was normalised to example.com

  const declined = (tool.execute as unknown as (i: unknown, c: unknown) => Promise<string>)({ label: "x" }, { toolCallId: "t2" });
  await new Promise((r2) => setTimeout(r2, 10));
  declineSecret("a", "t2");
  assert.match(await declined, /did not provide it/);

  assert.equal(browseNeedsApproval({ url: "https://example.com/", actions: [{ type: "fill", selector: "#c", value: "secret:abcdef012345" }] }), true);
  assert.equal(browseNeedsApproval({ url: "https://example.com/", actions: [{ type: "fill", selector: "#c", value: "plain" }] }), false);
});

test("a typed secret is never written to disk", async () => {
  clearSecrets();
  const w = requestSecret("a", "disk1", { label: "x" });
  submitSecret("a", "disk1", "UNIQUE-SECRET-7731");
  await w;
  const dir = path.dirname(process.env.DATABASE_PATH!);
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) assert.ok(!fs.readFileSync(path.join(dir, f)).includes("UNIQUE-SECRET-7731"), f);
});

test("a code with no site named is tied to the page it was approved for", async () => {
  clearSecrets();
  const w = requestSecret("a", "n1", { label: "x" });
  submitSecret("a", "n1", "777777");
  const r = resolveSecretRefs("a", "https://www.bank.example/otp", fill((await w)!));
  assert.deepEqual((r.actions[0] as { sites?: string[] }).sites, ["bank.example"]);
});

test("a failed browser step leaves the code for a retry, up to three tries", async () => {
  clearSecrets();
  const w = requestSecret("a", "f1", { label: "x" });
  submitSecret("a", "f1", "555555");
  const id = (await w)!;
  for (let i = 0; i < 2; i++) {
    const r = resolveSecretRefs("a", "https://x.example/", fill(id)); // still there after a failed try
    assert.deepEqual(r.values, ["555555"]);
    settleSecrets(r.used, false);
  }
  settleSecrets(resolveSecretRefs("a", "https://x.example/", fill(id)).used, false); // third failure gives it up
  assert.throws(() => resolveSecretRefs("a", "https://x.example/", fill(id)), /expired or was already used/);

  const w2 = requestSecret("a", "f2", { label: "x" });
  submitSecret("a", "f2", "666666");
  const id2 = (await w2)!;
  settleSecrets(resolveSecretRefs("a", "https://x.example/", fill(id2)).used, false);
  settleSecrets(resolveSecretRefs("a", "https://x.example/", fill(id2)).used, true); // a step that completes uses it up
  assert.throws(() => resolveSecretRefs("a", "https://x.example/", fill(id2)), /expired or was already used/);
});

test("two steps cannot type one code at once, a retry stays on its first site, and one handle in two fills costs one try", async () => {
  clearSecrets();
  const w = requestSecret("a", "c1", { label: "x" });
  submitSecret("a", "c1", "888888");
  const id = (await w)!;
  const first = resolveSecretRefs("a", "https://bank.example/otp", fill(id));
  assert.throws(() => resolveSecretRefs("a", "https://bank.example/otp", fill(id)), /being typed by another step/); // reserved while the first runs
  settleSecrets(first.used, false); // that step failed: free again
  assert.throws(() => resolveSecretRefs("a", "https://evil.example/", fill(id)), /is for bank.example/); // no named site: pinned to the first page
  const twice = resolveSecretRefs("a", "https://bank.example/otp", [...fill(id), ...fill(id)]);
  assert.deepEqual(twice.used, [id]); // listed once, so a failed call costs one try, not two
  settleSecrets(twice.used, true);
});
