import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getSetting, setSetting } from "./db";

/**
 * The Vault: logins, cards and contact details a bot can fill into its browser without the values entering the
 * conversation. Stored next to the database as data/vault.json, encrypted with AES-256-GCM. The key comes from
 * VAULT_SECRET in .env, or a random secret kept in the settings table (weaker: it sits beside the data; set
 * VAULT_SECRET to do better). The Vault is shared, but each entry lists which bots may use it ("all" or a list):
 * a bot can only see and fill the entries it has been allowed.
 */
export type Kind = "login" | "card" | "contact";
export type VaultEntry = { id: string; kind: Kind; label: string; sites: string[]; hint?: string; bots: string[] | "all"; fields: Record<string, string> };
/** What the UI and the model see: field names, never values. */
export type PublicEntry = Omit<VaultEntry, "fields"> & { fields: string[] };

/** More allowed entries than this are not listed in the prompt (a whole password manager would bloat every message and tell the model provider the user's account list). */
const MAX_PROMPT_ENTRIES = 40;
const KINDS = new Set<string>(["login", "card", "contact"]);
const LIMITS = { label: 80, hint: 200, value: 1000, fields: 12, sites: 8 };
const file = () => path.join(path.dirname(path.resolve(process.env.DATABASE_PATH || "data/ghostdesk.db")), "vault.json");

function key() {
  let s = process.env.VAULT_SECRET || getSetting("vault_secret");
  if (!s) setSetting("vault_secret", (s = randomBytes(32).toString("hex")));
  return scryptSync(s, "ghostdesk-vault", 32);
}

function load(): VaultEntry[] {
  if (!fs.existsSync(file())) return [];
  const { iv, tag, data } = JSON.parse(fs.readFileSync(file(), "utf8")) as { iv: string; tag: string; data: string };
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"), { authTagLength: 16 });
  d.setAuthTag(Buffer.from(tag, "base64"));
  const raw = JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8")) as (Partial<VaultEntry> & { site?: string })[];
  // Entries saved before sites and bot access existed: one site becomes a list, and they stay usable by every bot until you narrow them.
  return raw.map((e) => ({ ...e, sites: e.sites ?? (e.site ? [e.site] : []), bots: e.bots ?? "all" }) as VaultEntry);
}

function save(entries: VaultEntry[]) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(entries), "utf8"), c.final()]);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") }));
  fs.renameSync(tmp, file()); // a crash mid-write never leaves a half file behind
}

/** Encrypt or decrypt one string with the Vault's key (connection sign-in tokens use this, so they never sit in the database in the clear). */
export function seal(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}
export function unseal(sealed: string): string {
  const [iv, tag, data] = sealed.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv, { authTagLength: 16 });
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}

const publicOf = (e: VaultEntry): PublicEntry => ({ ...e, fields: Object.keys(e.fields) });
export const listVault = (): PublicEntry[] => load().map(publicOf);
const allowed = (e: VaultEntry, bot: string) => e.bots === "all" || e.bots.includes(bot);

/** "https://GitHub.com/login" becomes "github.com". */
export function normaliseSite(site: string): string | undefined {
  const s = site.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
  return s || undefined;
}

const luhn = (n: string) => [...n].reverse().reduce((sum, ch, i) => sum + (i % 2 ? ((+ch * 2) % 10) + (+ch >= 5 ? 1 : 0) : +ch), 0) % 10 === 0;

type Input = { kind?: unknown; label?: unknown; site?: unknown; sites?: unknown; hint?: unknown; bots?: unknown; fields?: unknown };

/** Check and tidy one entry's input. Throws a plain sentence the UI can show. */
function build(input: Input, id: string): VaultEntry {
  const kind = String(input.kind);
  if (!KINDS.has(kind)) throw new Error("kind must be login, card or contact");
  const label = String(input.label ?? "").trim().slice(0, LIMITS.label);
  if (!label) throw new Error("Give the entry a name");
  const sites = [...new Set((Array.isArray(input.sites) ? input.sites : [input.site]).map((x) => normaliseSite(String(x ?? ""))).filter((x): x is string => !!x))].slice(0, LIMITS.sites);
  if (kind !== "contact" && sites.length === 0) throw new Error(kind === "card" ? "A card needs the site it may be used on" : "A login needs the site it belongs to");
  const raw = (input.fields ?? {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/i.test(k) || typeof v !== "string" || !v) continue;
    if (v.length > LIMITS.value) throw new Error('"' + k + '" is too long (' + LIMITS.value + " characters max)");
    if (Object.keys(fields).length >= LIMITS.fields) throw new Error("At most " + LIMITS.fields + " fields");
    fields[k.toLowerCase()] = v;
  }
  if (Object.keys(fields).length === 0) throw new Error("Fill in at least one field");
  if (kind === "card") {
    const n = (fields.number ?? "").replace(/[\s-]/g, "");
    if (!/^\d{12,19}$/.test(n) || !luhn(n)) throw new Error("That card number does not look right");
    fields.number = n;
  }
  const bots = input.bots === "all" ? "all" : Array.isArray(input.bots) ? [...new Set(input.bots.map(String))] : [];
  return { id, kind: kind as Kind, label, sites: kind === "contact" ? [] : sites, hint: String(input.hint ?? "").trim().slice(0, LIMITS.hint) || undefined, bots, fields };
}

/** A new entry. With no "bots" given, no bot may use it until you say so. */
export function addVaultEntry(input: Input): PublicEntry {
  const entry = build(input, randomUUID().slice(0, 8));
  save([...load(), entry]);
  return publicOf(entry);
}

/** Change an entry. Fields you leave blank keep their saved value (values are never sent back to be edited). */
export function updateVaultEntry(id: string, patch: Input): PublicEntry {
  const entries = load();
  const old = entries.find((e) => e.id === id);
  if (!old) throw new Error("No such Vault entry");
  const given = Object.fromEntries(Object.entries((patch.fields ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v));
  const next = build({ kind: old.kind, label: patch.label ?? old.label, sites: patch.sites ?? old.sites, hint: patch.hint ?? old.hint, bots: patch.bots ?? old.bots, fields: { ...old.fields, ...given } }, id);
  save(entries.map((e) => (e.id === id ? next : e)));
  return publicOf(next);
}

/** Many entries at once (a CSV import). Duplicates (same kind, site and username or card number) and unusable rows are skipped and counted. */
export function importVaultEntries(rows: Input[], bots: unknown): { added: number; skipped: number } {
  const entries = load();
  const key = (e: VaultEntry) => [e.kind, e.sites.join(), e.fields.username ?? e.fields.number ?? ""].join("|");
  const seen = new Set(entries.map(key));
  let added = 0;
  let skipped = 0;
  for (const r of rows) {
    try {
      const e = build({ ...r, bots }, randomUUID().slice(0, 8));
      if (seen.has(key(e))) throw new Error("duplicate");
      seen.add(key(e));
      entries.push(e);
      added++;
    } catch {
      skipped++;
    }
  }
  if (added) save(entries);
  return { added, skipped };
}

export function removeVaultEntry(id: string) {
  save(load().filter((e) => e.id !== id));
}

const REF = /^vault:([\w-]+)\.([\w-]+)$/;
export const usesVault = (actions?: { value?: string }[]) => !!actions?.some((a) => REF.test(a.value ?? ""));

export type Resolved<A> = { actions: A[]; values: string[] };

/**
 * Replace `vault:<id>.<field>` values in browse actions with the real values, and attach the matching site to each
 * one so the browser script can refuse the fill if the page it is on by then belongs to another host (redirects,
 * clicks). Only a `fill` may carry a reference: a `press` would hand the value to a key-name error message.
 * A bot can only use entries it has been allowed. Values are kept out of the conversation, not out of code the bot
 * runs inside its own computer: the resolved command line and the browser profile live there.
 */
export function resolveVaultRefs<A extends { type?: string; value?: string }>(bot: string, url: string, actions: A[]): Resolved<A> {
  if (!usesVault(actions)) return { actions, values: [] };
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  const entries = load();
  const values: string[] = [];
  const out = actions.map((a) => {
    const m = REF.exec(a.value ?? "");
    if (!m) return a;
    if (a.type !== "fill") throw new Error("a Vault value can only be used in a fill action");
    const e = entries.find((x) => x.id === m[1] && allowed(x, bot));
    if (!e) throw new Error('no Vault entry "' + m[1] + '" for this bot');
    const site = e.sites.find((s) => host === s || host.endsWith("." + s));
    if (e.kind !== "contact" && !site) throw new Error('"' + e.label + '" is for ' + e.sites.join(", ") + ", not " + host);
    const v = e.fields[m[2]];
    if (v === undefined) throw new Error('"' + e.label + '" has no field "' + m[2] + '"');
    values.push(v);
    return { ...a, value: v, sites: e.sites }; // the browser re-checks the page it is on at fill time, against any of them
  });
  return { actions: out, values };
}

/** Blank out any resolved value that a page, URL or error message echoed back, before the text reaches the model. */
const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export function scrubValues(output: string, values: string[]): string {
  let s = output;
  for (const v of [...values].sort((a, b) => b.length - a.length)) { // longest first, so a short value that is part of a longer one cannot leave the rest showing
    const digits = v.replace(/\D/g, "");
    const forms = new Set([v, encodeURIComponent(v), new URLSearchParams({ v }).toString().slice(2), escapeHtml(v), JSON.stringify(v).slice(1, -1)]); // the last is how a quote or backslash looks inside the browser's JSON output
    if (/^\d{12,19}$/.test(v)) for (const g of [4, 5, 6]) forms.add(digits.replace(new RegExp("(\\d{" + g + "})(?=\\d)", "g"), "$1 "));
    for (const needle of forms) if (needle) s = s.split(needle).join("[vault]");
  }
  return s;
}

/** Appended to the system prompt so the bot knows what it may fill, by name only. Entries it has not been allowed are not mentioned. */
export function vaultPrompt(bot: string): string {
  let entries: PublicEntry[];
  try {
    entries = load().filter((e) => allowed(e, bot)).map(publicOf);
  } catch {
    return "# Vault\nThe Vault file could not be read (wrong VAULT_SECRET?), so no saved logins are available."; // never take every chat down with it
  }
  if (entries.length === 0) return "";
  if (entries.length > MAX_PROMPT_ENTRIES) {
    const compact = entries.slice(0, 200).map((e) => "- " + e.id + " " + e.label + " (" + e.kind + ")");
    return "# Vault\nYou may use " + entries.length + " saved entries (shown by id and name only). To use one, give browse_web a fill action whose value is vault:<id>.<field>; the user can tell you the fields (login: username, password; card: number, expiry, cvc, name). Every use asks the user first, and a login or card only works on its own site(s).\n" + compact.join("\n") + (entries.length > 200 ? "\n(and more; ask the user)" : "");
  }
  const lines = entries.map((e) => "- " + e.id + " (" + e.kind + ") " + e.label + (e.sites.length ? " for " + e.sites.join(", ") : "") + ": fields " + e.fields.join(", ") + (e.hint ? ". " + e.hint : ""));
  return "# Vault\nSaved logins, cards and contact details you are allowed to use. To use one, give browse_web a fill action whose value is vault:<id>.<field>; the real value is typed in for you and never enters this conversation. A login or card only works on its own site(s). Every use asks the user first. Use an entry only when the user's task calls for it.\n" + lines.join("\n");
}
