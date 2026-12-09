import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getSetting, setSetting } from "./db";

/**
 * The Vault: logins and contact details a bot can fill into its browser without the values entering the conversation.
 * Stored next to the database as data/vault.json, encrypted with AES-256-GCM. The key comes from VAULT_SECRET in
 * .env, or a random secret kept in the settings table (weaker: it sits beside the data; set VAULT_SECRET to do better).
 */
export type VaultEntry = { id: string; kind: "login" | "contact"; label: string; site?: string; hint?: string; fields: Record<string, string> };
/** What the UI and the model see: field names, never values. */
export type PublicEntry = Omit<VaultEntry, "fields"> & { fields: string[] };

const KINDS = new Set(["login", "contact"]);
const LIMITS = { label: 80, hint: 200, value: 1000, fields: 10 };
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
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8"));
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

/** "https://GitHub.com/login" becomes "github.com". */
export function normaliseSite(site: string): string | undefined {
  const s = site.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
  return s || undefined;
}

export function addVaultEntry(input: { kind: unknown; label: unknown; site?: unknown; hint?: unknown; fields: unknown }): PublicEntry {
  const kind = String(input.kind);
  if (!KINDS.has(kind)) throw new Error("kind must be login or contact");
  const label = String(input.label ?? "").trim().slice(0, LIMITS.label);
  if (!label) throw new Error("Give the entry a name");
  const site = normaliseSite(String(input.site ?? ""));
  if (kind === "login" && !site) throw new Error("A login needs the site it belongs to");
  const raw = (input.fields ?? {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/i.test(k) || typeof v !== "string" || !v) continue;
    if (v.length > LIMITS.value) throw new Error(`"${k}" is too long (${LIMITS.value} characters max)`);
    if (Object.keys(fields).length >= LIMITS.fields) throw new Error(`At most ${LIMITS.fields} fields`);
    fields[k.toLowerCase()] = v;
  }
  if (Object.keys(fields).length === 0) throw new Error("Fill in at least one field");
  const entry: VaultEntry = {
    id: randomUUID().slice(0, 8),
    kind: kind as VaultEntry["kind"],
    label,
    site,
    hint: String(input.hint ?? "").trim().slice(0, LIMITS.hint) || undefined,
    fields,
  };
  const entries = load();
  entries.push(entry);
  save(entries);
  return publicOf(entry);
}

export function removeVaultEntry(id: string) {
  save(load().filter((e) => e.id !== id));
}

const REF = /^vault:([\w-]+)\.([\w-]+)$/;
export const usesVault = (actions?: { value?: string }[]) => !!actions?.some((a) => REF.test(a.value ?? ""));

export type Resolved<A> = { actions: A[]; values: string[] };

/**
 * Replace `vault:<id>.<field>` values in browse actions with the real values, and attach the entry's site to each
 * one so the browser script can refuse the fill if the page it is on by then belongs to another host (redirects,
 * clicks). Only a `fill` may carry a reference: a `press` would hand the value to a key-name error message.
 * Values are kept out of the conversation, not out of code the bot runs inside its own computer: the resolved
 * command line and the browser profile live there.
 */
export function resolveVaultRefs<A extends { type?: string; value?: string }>(url: string, actions: A[]): Resolved<A> {
  if (!usesVault(actions)) return { actions, values: [] };
  const host = new URL(url).host.toLowerCase().replace(/^www\./, "");
  const entries = load();
  const values: string[] = [];
  const out = actions.map((a) => {
    const m = REF.exec(a.value ?? "");
    if (!m) return a;
    if (a.type !== "fill") throw new Error("a Vault value can only be used in a fill action");
    const e = entries.find((x) => x.id === m[1]);
    if (!e) throw new Error(`no Vault entry "${m[1]}"`);
    if (e.site && host !== e.site && !host.endsWith("." + e.site)) throw new Error(`"${e.label}" is for ${e.site}, not ${host}`);
    const v = e.fields[m[2]];
    if (v === undefined) throw new Error(`"${e.label}" has no field "${m[2]}"`);
    values.push(v);
    return { ...a, value: v, site: e.site };
  });
  return { actions: out, values };
}

/** Blank out any resolved value that a page, URL or error message echoed back, before the text reaches the model. */
export function scrubValues(output: string, values: string[]): string {
  let s = output;
  for (const v of values) for (const needle of new Set([v, encodeURIComponent(v)])) if (needle) s = s.split(needle).join("[vault]");
  return s;
}

/** Appended to the system prompt so the bot knows what it can fill, by name only. */
export function vaultPrompt(): string {
  let entries: PublicEntry[];
  try {
    entries = listVault();
  } catch {
    return "# Vault\nThe Vault file could not be read (wrong VAULT_SECRET?), so no saved logins are available."; // never take every chat down with it
  }
  if (entries.length === 0) return "";
  const lines = entries.map((e) => `- ${e.id} (${e.kind}) ${e.label}${e.site ? ` for ${e.site}` : ""}: fields ${e.fields.join(", ")}${e.hint ? `. ${e.hint}` : ""}`);
  return `# Vault\nSaved logins and contact details. To use one, give browse_web a fill action whose value is vault:<id>.<field>; the real value is typed in for you and never enters this conversation. A login only works on its own site. Every use asks the user first.\n${lines.join("\n")}`;
}
