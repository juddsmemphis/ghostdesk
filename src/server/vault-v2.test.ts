import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { scrubValues, addVaultEntry, importVaultEntries, listVault, removeVaultEntry, resolveVaultRefs, seal, updateVaultEntry, vaultPrompt } from "./vault";
import { parseCsv, toImportRows } from "./vault-import";

const diskFile = () => path.join(path.dirname(process.env.DATABASE_PATH!), "vault.json");

test("a bot can only see and use entries it was allowed; a new entry is allowed to nobody", () => {
  const e = addVaultEntry({ kind: "login", label: "Shop", sites: ["shop.example", "https://www.pay.example/x"], fields: { username: "u", password: "p" } });
  assert.deepEqual(e.bots, []);
  assert.deepEqual(e.sites, ["shop.example", "pay.example"]);
  const ref = [{ type: "fill", value: `vault:${e.id}.password` }];
  assert.equal(vaultPrompt("a"), "");
  assert.throws(() => resolveVaultRefs("a", "https://shop.example/", ref), /for this bot/);

  updateVaultEntry(e.id, { bots: ["a"] });
  assert.match(vaultPrompt("a"), /Shop for shop.example, pay.example/);
  assert.equal(vaultPrompt("b"), ""); // not even mentioned to a bot that is not allowed
  assert.throws(() => resolveVaultRefs("b", "https://shop.example/", ref), /for this bot/);
  assert.equal(resolveVaultRefs("a", "https://shop.example/", ref).values[0], "p");
  const r = resolveVaultRefs("a", "https://www.pay.example:8443/", ref); // any of the sites (a port does not matter); the browser re-checks all of them at fill time
  assert.deepEqual((r.actions[0] as { sites?: string[] }).sites, ["shop.example", "pay.example"]);
  assert.throws(() => resolveVaultRefs("a", "https://other.example/", ref), /is for shop.example, pay.example/);

  updateVaultEntry(e.id, { bots: "all" });
  assert.match(vaultPrompt("zzz"), /Shop/);
  removeVaultEntry(e.id);
});

test("a card needs a valid number and its sites, is encrypted, and is used only there", () => {
  assert.throws(() => addVaultEntry({ kind: "card", label: "Visa", sites: ["shop.example"], fields: { number: "4111 1111 1111 1112" } }), /does not look right/);
  assert.throws(() => addVaultEntry({ kind: "card", label: "Visa", fields: { number: "4111111111111111" } }), /needs the site/);
  const c = addVaultEntry({ kind: "card", label: "Visa", sites: ["shop.example"], bots: ["a"], fields: { number: "4111 1111 1111 1111", expiry: "12/30", cvc: "123" } });
  assert.deepEqual(c.fields, ["number", "expiry", "cvc"]);
  const disk = fs.readFileSync(diskFile(), "utf8");
  assert.ok(!disk.includes("4111") && !disk.includes("123"));
  const ref = [{ type: "fill", value: `vault:${c.id}.number` }];
  assert.equal(resolveVaultRefs("a", "https://shop.example/pay", ref).values[0], "4111111111111111");
  assert.throws(() => resolveVaultRefs("a", "https://evil.example/pay", ref), /is for shop.example/);
  assert.ok(!vaultPrompt("a").includes("4111"));
  removeVaultEntry(c.id);
});

test("editing keeps values you leave blank and never returns them", () => {
  const e = addVaultEntry({ kind: "login", label: "Mail", site: "mail.example", bots: ["a"], fields: { username: "me", password: "old" } });
  const u = updateVaultEntry(e.id, { label: "Mail 2", fields: { username: "", password: "new" } });
  assert.equal(u.label, "Mail 2");
  assert.ok(!JSON.stringify(u).includes("new"));
  const ref = (f: string) => [{ type: "fill", value: `vault:${e.id}.${f}` }];
  assert.equal(resolveVaultRefs("a", "https://mail.example/", ref("password")).values[0], "new");
  assert.equal(resolveVaultRefs("a", "https://mail.example/", ref("username")).values[0], "me");
  assert.throws(() => updateVaultEntry("nope", {}), /No such/);
  removeVaultEntry(e.id);
});

test("entries saved before sites and bot access existed still open, usable by every bot", () => {
  const [iv, tag, data] = seal(JSON.stringify([{ id: "legacy01", kind: "login", label: "Old", site: "old.example", fields: { password: "x" } }])).split(".");
  fs.writeFileSync(diskFile(), JSON.stringify({ iv, tag, data }));
  const [e] = listVault();
  assert.deepEqual([e.bots, e.sites], ["all", ["old.example"]]);
  assert.equal(resolveVaultRefs("any", "https://old.example/", [{ type: "fill", value: "vault:legacy01.password" }]).values[0], "x");
  removeVaultEntry("legacy01");
});

const LASTPASS = `url,username,password,totp,extra,name,grouping,fav
https://github.com/login,ghost,"p,w""1",,,GitHub,,0
http://sn,,,,"NoteType:Credit Card
Name on Card:Judd J
Number:4111111111111111
Security Code:123
Expiration Date:March,2030",My Visa,,0
https://nopass.example,me,,,,NoPass,,0
`;

test("CSV exports from the common password managers are understood", () => {
  assert.deepEqual(parseCsv('a,"b,c","d""e"\r\n1,2,3\r\n'), [["a", "b,c", 'd"e'], ["1", "2", "3"]]);
  const lp = toImportRows(LASTPASS);
  assert.equal(lp.length, 2);
  assert.deepEqual(lp[0], { kind: "login", label: "GitHub", site: "https://github.com/login", fields: { username: "ghost", password: 'p,w"1' } });
  assert.deepEqual(lp[1], { kind: "card", label: "My Visa", fields: { number: "4111111111111111", cvc: "123", name: "Judd J", expiry: "03/30" } });

  const chrome = toImportRows("name,url,username,password,note\nExample,https://example.com/,me,pw,\n");
  assert.equal(chrome[0].site, "https://example.com/");
  const bitwarden = toImportRows("folder,favorite,type,name,login_uri,login_username,login_password\n,,login,Bw,https://bw.example,u,p\n");
  assert.deepEqual(bitwarden[0].fields, { username: "u", password: "p" });
  const onePass = toImportRows("Title,Url,Username,Password,Notes\nOP,https://op.example,u,p,\n");
  assert.equal(onePass[0].label, "OP");
  const apple = toImportRows("Title,URL,Username,Password,Notes,OTPAuth\nAp,https://ap.example,u,p,,\n");
  assert.equal(apple[0].site, "https://ap.example");
  const firefox = toImportRows("url,username,password,httpRealm\nhttps://ff.example,u,p,\n");
  assert.equal(firefox[0].label, "https://ff.example");
});

test("import adds usable rows, skips duplicates and cards without a site, and honours the chosen bots", () => {
  const rows = toImportRows(LASTPASS);
  const first = importVaultEntries(rows, ["a"]);
  assert.deepEqual(first, { added: 1, skipped: 1 }); // the card has no site to bind to
  assert.deepEqual(importVaultEntries(rows, ["a"]), { added: 0, skipped: 2 }); // same file again adds nothing
  const g = listVault().find((e) => e.label === "GitHub")!;
  assert.deepEqual([g.bots, g.sites], [["a"], ["github.com"]]);
  assert.equal(vaultPrompt("b"), "");
  removeVaultEntry(g.id);
});

test("an old entry with no site is refused everywhere, a contact fills anywhere, and a bot with too many entries is not shown them all", () => {
  const [iv, tag, data] = seal(JSON.stringify([{ id: "nosite01", kind: "login", label: "Old", fields: { password: "x" } }])).split(".");
  fs.writeFileSync(diskFile(), JSON.stringify({ iv, tag, data }));
  assert.throws(() => resolveVaultRefs("any", "https://anywhere.example/", [{ type: "fill", value: "vault:nosite01.password" }]), /is for/);
  removeVaultEntry("nosite01");
  const c = addVaultEntry({ kind: "contact", label: "Me", bots: "all", fields: { city: "Brooklyn" } });
  assert.equal(resolveVaultRefs("any", "https://anywhere.example/", [{ type: "fill", value: `vault:${c.id}.city` }]).values[0], "Brooklyn");
  removeVaultEntry(c.id);
  for (let i = 0; i < 41; i++) addVaultEntry({ kind: "login", label: `L${i}`, site: `s${i}.example`, bots: "all", fields: { password: "p" + i } });
  const p = vaultPrompt("any");
  assert.ok(p.includes("41 saved entries (shown by id and name only)"));
  assert.ok(!p.includes("s1.example") && p.includes("L40"));
  for (const e of listVault()) removeVaultEntry(e.id);
});

test("scrubbing catches form encoding, HTML escaping and grouped card digits", () => {
  const out = scrubValues("q=a+b%21%27 and &quot;x&quot; and 4111 1111 1111 1111 and 41111 11111 11111 1", ["a b!'", '"x"', "4111111111111111"]);
  assert.equal(out, "q=[vault] and &quot;x&quot; and [vault] and [vault]".replace("&quot;x&quot;", "[vault]"));
});
