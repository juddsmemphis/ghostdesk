/**
 * Password-manager CSV exports, read on this machine (the browser parses the file; it is never uploaded).
 * Pure functions with no imports, so the browser and the tests can both use them.
 * Understands the exports of 1Password, Chrome, Edge, Safari, Apple Passwords, Firefox, Bitwarden and LastPass
 * by their column names. LastPass also carries cards as secure notes.
 */
export type ImportRow = { kind: "login" | "card"; label: string; site?: string; fields: Record<string, string> };

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, optional BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (cell += '"', i++);
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell), (cell = "");
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

const SITE = ["url", "login_uri", "website", "web site", "site", "origin"];
const USER = ["username", "login_username", "user", "login", "email"];
const PASS = ["password", "login_password"];
const NAME = ["name", "title", "label"];

/** LastPass keeps a card as a secure note whose "extra" column reads "NoteType:Credit Card\nNumber:...". */
function lastPassCard(extra: string, name: string): ImportRow | undefined {
  if (!/NoteType:\s*Credit Card/i.test(extra)) return;
  const get = (k: string) => new RegExp("^" + k + ":(.*)$", "im").exec(extra)?.[1].trim() ?? "";
  const number = get("Number");
  if (!number) return;
  const fields: Record<string, string> = { number };
  const exp = get("Expiration Date").replace(/^([A-Za-z]+),\s*(\d{4})$/, (_m, mon: string, y: string) => String(new Date(`${mon} 1, 2000`).getMonth() + 1).padStart(2, "0") + "/" + y.slice(2));
  if (exp) fields.expiry = exp;
  if (get("Security Code")) fields.cvc = get("Security Code");
  if (get("Name on Card")) fields.name = get("Name on Card");
  return { kind: "card", label: name || "Card", fields };
}

/** Rows ready for the Vault. Logins without a site or a password are dropped; cards still need a site added by the user. */
export function toImportRows(csv: string): ImportRow[] {
  const [head, ...body] = parseCsv(csv);
  if (!head) return [];
  const cols = head.map((h) => h.trim().toLowerCase());
  const at = (r: string[], names: string[]) => {
    for (const n of names) {
      const i = cols.indexOf(n);
      if (i >= 0 && r[i]?.trim()) return r[i].trim();
    }
    return "";
  };
  const out: ImportRow[] = [];
  for (const r of body) {
    const name = at(r, NAME);
    const extra = at(r, ["extra", "notes", "note"]);
    const card = lastPassCard(extra, name);
    if (card) {
      out.push(card);
      continue;
    }
    const password = at(r, PASS);
    const site = at(r, SITE);
    if (!password || !site || /^https?:\/\/sn\/?$/.test(site)) continue; // secure notes and rows with nothing to sign in with
    const username = at(r, USER);
    out.push({ kind: "login", label: name || site, site, fields: { ...(username && { username }), password } });
  }
  return out;
}
