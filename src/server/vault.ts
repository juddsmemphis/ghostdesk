import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getSetting, setSetting } from "./db";

/**
 * The Vault: logins and contact details a bot can fill into its browser without ever seeing the values.
 * Stored next to the database as data/vault.json, encrypted with AES-256-GCM. The key comes from VAULT_SECRET in
 * .env, or a random secret kept in the settings table (weaker: it sits beside the data; set VAULT_SECRET to do better).
 */
export type VaultEntry = { id: string; kind: "login" | "contact"; label: string; site?: string; hint?: string; fields: Record<string, string> };
/** What the UI and the model see: field names, never values. */
export type PublicEntry = Omit<VaultEntry, "fields"> & { fields: string[] };

const KINDS = new Set(["login", "contact"]);
const file = () => path.join(path.dirname(path.resolve(process.env.DATABASE_PATH || "data/ghostdesk.db")), "vault.json");

function key() {
  let s = process.env.VAULT_SECRET || getSetting("vault_secret");
  if (!s) setSetting("vault_secret", (s = randomBytes(32).toString("hex")));
  return createHash("sha256").update(s).digest();
}

function load(): VaultEntry[] {
  if (!fs.existsSync(file())) return [];
  const { iv, tag, data } = JSON.parse(fs.readFileSync(file(), "utf8")) as { iv: string; tag: string; data: string };
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8"));
}

function save(entries: VaultEntry[]) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(entries), "utf8"), c.final()]);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") }));
}

const publicOf = (e: VaultEntry): PublicEntry => ({ ...e, fields: Object.keys(e.fields) });

export const listVault = (): PublicEntry[] => load().map(publicOf);

/** "https://GitHub.com/login" becomes "github.com"; an empty site means the entry may be used anywhere. */
export function normaliseSite(site: string): string | undefined {
  const s = site.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
  return s || undefined;
}

export function addVaultEntry(input: { kind: unknown; label: unknown; site?: unknown; hint?: unknown; fields: unknown }): PublicEntry {
  const kind = String(input.kind);
  if (!KINDS.has(kind)) throw new Error("kind must be login or contact");
  const label = String(input.label ?? "").trim();
  if (!label) throw new Error("Give the entry a name");
  const raw = (input.fields ?? {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (/^[a-z][a-z0-9_-]{0,31}$/i.test(k) && typeof v === "string" && v) fields[k.toLowerCase()] = v;
  if (Object.keys(fields).length === 0) throw new Error("Fill in at least one field");
  const entry: VaultEntry = {
    id: randomUUID().slice(0, 8),
    kind: kind as VaultEntry["kind"],
    label,
    site: normaliseSite(String(input.site ?? "")),
    hint: String(input.hint ?? "").trim() || undefined,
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

/**
 * Replace `vault:<id>.<field>` values in browse actions with the real values. A login with a site only resolves on a
 * page of that site (or a subdomain), so a bot cannot be talked into typing a password somewhere else.
 * shortcut: the resolved values travel to the container as a command-line argument, so they are briefly visible to
 * `ps` inside that bot's own container; move to stdin if the container ever runs anything untrusted.
 */
export function resolveVaultRefs<A extends { value?: string }>(url: string, actions: A[]): A[] {
  if (!usesVault(actions)) return actions;
  const host = new URL(url).host.toLowerCase().replace(/^www\./, "");
  const entries = load();
  return actions.map((a) => {
    const m = REF.exec(a.value ?? "");
    if (!m) return a;
    const e = entries.find((x) => x.id === m[1]);
    if (!e) throw new Error(`no Vault entry "${m[1]}"`);
    if (e.site && host !== e.site && !host.endsWith("." + e.site)) throw new Error(`"${e.label}" is for ${e.site}, not ${host}`);
    const v = e.fields[m[2]];
    if (v === undefined) throw new Error(`"${e.label}" has no field "${m[2]}"`);
    return { ...a, value: v };
  });
}

/** Appended to the system prompt so the bot knows what it can fill, by name only. */
export function vaultPrompt(): string {
  const entries = listVault();
  if (entries.length === 0) return "";
  const lines = entries.map((e) => `- ${e.id} (${e.kind}) ${e.label}${e.site ? ` for ${e.site}` : ""}: fields ${e.fields.join(", ")}${e.hint ? `. ${e.hint}` : ""}`);
  return `# Vault\nSaved logins and contact details. To use one, give browse_web a fill action whose value is vault:<id>.<field>; the real value is typed in for you and you never see it. A login only works on its own site. Every use asks the user first.\n${lines.join("\n")}`;
}
