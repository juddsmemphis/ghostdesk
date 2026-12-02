import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { browseNeedsApproval } from "./tools";
import { addVaultEntry, listVault, normaliseSite, removeVaultEntry, resolveVaultRefs, vaultPrompt } from "./vault";

test("vault entries are encrypted on disk and listed without their values", () => {
  assert.deepEqual(listVault(), []);
  assert.equal(vaultPrompt(), "");
  const e = addVaultEntry({ kind: "login", label: "GitHub", site: "https://www.GitHub.com/login", hint: "use for repos", fields: { username: "ghost", password: "hunter2" } });
  assert.equal(e.site, "github.com");
  assert.deepEqual(e.fields, ["username", "password"]);
  const onDisk = fs.readFileSync(path.join(path.dirname(process.env.DATABASE_PATH!), "vault.json"), "utf8");
  assert.ok(!onDisk.includes("hunter2") && !onDisk.includes("ghost"));
  assert.match(vaultPrompt(), /GitHub for github.com: fields username, password\. use for repos/);
  assert.ok(!vaultPrompt().includes("hunter2"));
  assert.throws(() => addVaultEntry({ kind: "login", label: "x", fields: {} }), /at least one field/);
  assert.equal(normaliseSite("  "), undefined);
});

test("vault references resolve only on the entry's own site, and always ask first", () => {
  const id = listVault().find((e) => e.label === "GitHub")!.id;
  const actions = [{ type: "fill", selector: "#u", value: `vault:${id}.username` }, { type: "fill", selector: "#p", value: `vault:${id}.password` }];
  assert.deepEqual(resolveVaultRefs("https://github.com/login", actions).map((a) => a.value), ["ghost", "hunter2"]);
  assert.deepEqual(resolveVaultRefs("https://gist.github.com/x", actions).map((a) => a.value), ["ghost", "hunter2"]);
  assert.throws(() => resolveVaultRefs("https://evil.example/login", actions), /is for github.com, not evil.example/);
  assert.throws(() => resolveVaultRefs("https://github.com/", [{ value: `vault:${id}.token` }]), /no field "token"/);
  assert.throws(() => resolveVaultRefs("https://github.com/", [{ value: "vault:nope.x" }]), /no Vault entry/);
  assert.equal(resolveVaultRefs("https://github.com/", [{ value: "plain" }])[0].value, "plain");

  const fillOnly = { url: "https://github.com/login", actions: actions as never };
  assert.equal(browseNeedsApproval({ url: "https://github.com/login", actions: [{ type: "fill", selector: "#q", value: "cats" }] }), false);
  assert.equal(browseNeedsApproval(fillOnly), true); // a Vault fill asks even without a click

  removeVaultEntry(id);
  assert.deepEqual(listVault(), []);
});
