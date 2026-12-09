import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { browseNeedsApproval } from "./tools";
import { addVaultEntry, listVault, normaliseSite, removeVaultEntry, resolveVaultRefs, scrubValues, vaultPrompt } from "./vault";

test("vault entries are encrypted on disk and listed without their values", () => {
  assert.deepEqual(listVault(), []);
  assert.equal(vaultPrompt("b"), "");
  const e = addVaultEntry({ kind: "login", label: "GitHub", site: "https://www.GitHub.com/login", hint: "use for repos", bots: "all", fields: { username: "ghost", password: "hunter2" } });
  assert.deepEqual(e.sites, ["github.com"]);
  assert.deepEqual(e.fields, ["username", "password"]);
  const onDisk = fs.readFileSync(path.join(path.dirname(process.env.DATABASE_PATH!), "vault.json"), "utf8");
  assert.ok(!onDisk.includes("hunter2") && !onDisk.includes("ghost"));
  assert.match(vaultPrompt("b"), /GitHub for github.com: fields username, password\. use for repos/);
  assert.ok(!vaultPrompt("b").includes("hunter2"));
  assert.throws(() => addVaultEntry({ kind: "login", label: "x", site: "x.com", fields: {} }), /at least one field/);
  assert.throws(() => addVaultEntry({ kind: "login", label: "x", fields: { password: "p" } }), /needs the site/);
  assert.throws(() => addVaultEntry({ kind: "contact", label: "x", fields: { note: "a".repeat(1001) } }), /too long/);
  assert.equal(normaliseSite("  "), undefined);
});

test("vault references resolve only in fills, carry their site, and the output is scrubbed", () => {
  const id = listVault().find((e) => e.label === "GitHub")!.id;
  const actions = [{ type: "fill", selector: "#u", value: `vault:${id}.username` }, { type: "fill", selector: "#p", value: `vault:${id}.password` }];
  const r = resolveVaultRefs("b", "https://github.com/login", actions);
  assert.deepEqual(r.actions.map((a) => [a.value, (a as { sites?: string[] }).sites]), [["ghost", ["github.com"]], ["hunter2", ["github.com"]]]);
  assert.deepEqual(r.values, ["ghost", "hunter2"]);
  assert.equal(resolveVaultRefs("b", "https://gist.github.com/x", actions).values.length, 2);
  assert.throws(() => resolveVaultRefs("b", "https://evil.example/login", actions), /is for github.com, not evil.example/);
  assert.throws(() => resolveVaultRefs("b", "https://github.com/", [{ type: "press", selector: "#p", value: `vault:${id}.password` }]), /only be used in a fill/);
  assert.throws(() => resolveVaultRefs("b", "https://github.com/", [{ type: "fill", value: `vault:${id}.token` }]), /no field "token"/);
  assert.throws(() => resolveVaultRefs("b", "https://github.com/", [{ type: "fill", value: "vault:nope.x" }]), /no Vault entry "nope" for this bot/);
  assert.equal(resolveVaultRefs("b", "https://github.com/", [{ type: "fill", value: "plain" }]).actions[0].value, "plain");

  const leaked = `Unknown key: "hunter2" at https://x/?q=${encodeURIComponent("hunter2")} user ghost`;
  assert.equal(scrubValues(leaked, r.values), `Unknown key: "[vault]" at https://x/?q=[vault] user [vault]`);

  assert.equal(browseNeedsApproval({ url: "https://github.com/login", actions: [{ type: "fill", selector: "#q", value: "cats" }] }), false);
  assert.equal(browseNeedsApproval({ url: "https://github.com/login", actions: actions as never }), true); // a Vault fill asks even without a click

  removeVaultEntry(id);
  assert.deepEqual(listVault(), []);
});
