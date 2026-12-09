import { unzipSync, strFromU8 } from "fflate";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { botDir, requireBot } from "./brain";
import { sqlite } from "./db";
import { describeMedia, MEDIA_TYPES } from "./media";

/**
 * Knowledge: a bot's permanent filing cabinet. Originals live in bots/<id>/kb/ and are never changed or summarised;
 * their text is indexed with SQLite full-text search so the bot can pull exact passages. The bot's computer does not
 * mount this folder: the only way a bot touches it is through the kb_* tools, and adding or removing asks the user.
 */
export type KbItem = { name: string; size: number; addedAt: number; chunks: number };
export type KbHit = { name: string; idx: number; text: string };

const CHUNK = 1200;
export const READ_MAX = 8000;
const MAX_FILE = 50 * 1024 * 1024;
const MAX_HTML = 2 * 1024 * 1024;
const MAX_UNZIPPED = 100e6;
export const kbDir = (bot: string) => path.join(botDir(requireBot(bot)), "kb");

/** A safe file name: the base name only, odd characters replaced. */
export const safeName = (name: string) => path.basename(name).replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "item";

/** Cut `<open … close>` blocks with plain index scans, so a page full of unclosed tags cannot stall the server. */
function cutBlocks(html: string, open: string, close: string): string {
  let out = "";
  let i = 0;
  const lower = html.toLowerCase();
  for (;;) {
    const a = lower.indexOf(open, i);
    if (a < 0) return out + html.slice(i);
    out += html.slice(i, a);
    const b = lower.indexOf(close, a + open.length);
    if (b < 0) return out;
    i = b + close.length;
  }
}

export function stripHtml(input: string) {
  let html = input.slice(0, MAX_HTML);
  for (const [open, close] of [["<head", "</head>"], ["<script", "</script>"], ["<style", "</style>"], ["<!--", "-->"]]) html = cutBlocks(html, open, close);
  return html
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const xmlText = (xml: string) => xml.replace(/<a:p>/g, "\n").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** The text of a file, by extension. Pictures, recordings and videos are described and transcribed by a model that can see and hear (see media.ts). */
export async function extractText(name: string, data: Buffer): Promise<string> {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".pdf") {
    const parser = new PDFParse({ data: new Uint8Array(data) });
    try {
      return (await parser.getText()).text;
    } finally {
      await parser.destroy();
    }
  }
  if (ext === ".docx") return (await mammoth.extractRawText({ buffer: data })).value;
  if (ext === ".pptx") {
    let total = 0; // only the slide XML is unpacked, and never more than MAX_UNZIPPED of it (a zip bomb would claim gigabytes)
    const files = unzipSync(new Uint8Array(data), { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) && (total += f.originalSize) < MAX_UNZIPPED });
    const slides = Object.keys(files).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
    return slides.map((f, i) => `Slide ${i + 1}\n${xmlText(strFromU8(files[f]))}`).join("\n\n");
  }
  if (ext === ".html" || ext === ".htm") return stripHtml(data.toString("utf8"));
  if (MEDIA_TYPES[ext]) return describeMedia(MEDIA_TYPES[ext][0], data, MEDIA_TYPES[ext][1]);
  if ([".zip", ".exe", ".dll", ".bin"].includes(ext)) return "";
  return data.toString("utf8");
}

/** Split on paragraph breaks into pieces of about CHUNK characters, so a search hit is a readable passage. */
export function chunk(text: string, size = CHUNK): string[] {
  const out: string[] = [];
  let cur = "";
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.trim();
    if (!p) continue;
    if (cur && cur.length + p.length + 2 > size) (out.push(cur), (cur = ""));
    if (p.length > size) {
      if (cur) (out.push(cur), (cur = ""));
      for (let i = 0; i < p.length; i += size) out.push(p.slice(i, i + size));
    } else cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) out.push(cur);
  return out;
}

export function listKnowledge(bot: string): KbItem[] {
  return sqlite()
    .prepare("SELECT name, size, added_at AS addedAt, chunks FROM kb_items WHERE bot = ? ORDER BY added_at DESC")
    .all(requireBot(bot)) as KbItem[];
}

const exists = (bot: string, name: string) => !!sqlite().prepare("SELECT 1 FROM kb_items WHERE bot = ? AND name = ?").get(bot, name);

function index(bot: string, name: string, size: number, text: string): KbItem {
  const db = sqlite();
  const parts = chunk(text);
  const addedAt = Date.now();
  db.transaction(() => {
    db.prepare("DELETE FROM kb_chunks WHERE bot = ? AND name = ?").run(bot, name);
    db.prepare("INSERT OR REPLACE INTO kb_items (bot, name, size, added_at, chunks, text) VALUES (?, ?, ?, ?, ?, ?)").run(bot, name, size, addedAt, parts.length, text);
    const ins = db.prepare("INSERT INTO kb_chunks (bot, name, idx, text) VALUES (?, ?, ?, ?)");
    parts.forEach((t, i) => ins.run(bot, name, i, t));
  })();
  return { name, size, addedAt, chunks: parts.length };
}

/**
 * Keep a file forever: the original goes in the folder, its text into the index. A name that is already kept is
 * refused unless `replace` is set (the Library UI sets it; a bot never does, so it cannot overwrite what you kept).
 */
export async function addKnowledge(bot: string, rawName: string, data: Buffer, replace = false): Promise<KbItem> {
  if (data.length > MAX_FILE) throw new Error("That file is over 50 MB");
  const name = safeName(rawName);
  if (!replace && exists(requireBot(bot), name)) throw new Error(`"${name}" is already kept; remove it first to replace it`);
  fs.mkdirSync(kbDir(bot), { recursive: true });
  fs.writeFileSync(path.join(kbDir(bot), name), data);
  let text = "";
  try {
    text = await extractText(name, data);
  } catch (e) {
    text = `(could not read the text of this file: ${(e as Error).message})`;
  }
  return index(bot, name, data.length, text);
}

const LOCAL_HOST = /^(localhost\.?|.+\.localhost\.?|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|\[::1?\]|\[::ffff:.*\]|\[fe80:.*\]|\[fc.*\]|\[fd.*\])$/i;
/** Loopback, link-local, private and carrier-grade NAT ranges, as plain IPs (what a name resolves to). */
const LOCAL_IP = /^(127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|::ffff:|fe80:|fc|fd)/i;
export const isLocalHost = (hostname: string) => LOCAL_HOST.test(hostname) || LOCAL_IP.test(hostname.replace(/^\[|\]$/g, ""));
const refuse = () => new Error("Pages on this machine or its own network cannot be kept this way");

/** True when the name is local by spelling, or resolves to a local address (so 127.0.0.1.nip.io is refused too). */
export async function pointsLocal(hostname: string, lookup = dns.lookup): Promise<boolean> {
  if (isLocalHost(hostname)) return true;
  try {
    const found = await lookup(hostname, { all: true });
    return found.some((a) => LOCAL_IP.test(a.address));
  } catch {
    return false; // a name that does not resolve fails at fetch time anyway
  }
}

/**
 * Fetch a page, checking every hop ourselves: a public address may not redirect the server into its own machine or
 * network (that would read other bots' chats or local services under an approval card that showed an innocent URL).
 */
export async function fetchPage(url: string, fetchImpl: typeof fetch = fetch, lookup = dns.lookup): Promise<Response> {
  let target = new URL(url);
  for (let hop = 0; ; hop++) {
    if (!/^https?:$/.test(target.protocol)) throw new Error("Only http(s) pages can be kept");
    if (await pointsLocal(target.hostname, lookup)) throw refuse();
    const res = await fetchImpl(target, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "GhostDesk" } });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc) return res;
    if (hop >= 5) throw new Error("Too many redirects");
    target = new URL(loc, target);
  }
}

/** Keep a web page: the HTML is saved as the original, the readable text is indexed. */
export async function addKnowledgeUrl(bot: string, url: string, replace = false, fetchImpl: typeof fetch = fetch, lookup = dns.lookup): Promise<KbItem> {
  requireBot(bot);
  const res = await fetchPage(url, fetchImpl, lookup);
  if (!res.ok) throw new Error(`The page answered ${res.status}`);
  if (Number(res.headers.get("content-length")) > MAX_FILE) throw new Error("That page is over 50 MB");
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_FILE) throw new Error("That page is over 50 MB");
  const u = new URL(url);
  const title = /<title[^>]*>([^<]{1,80})/i.exec(data.toString("utf8", 0, 20_000))?.[1]?.trim();
  const base = (title || `${u.hostname}${u.pathname}`).replace(/[^\w.\- ()]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100) || u.hostname;
  const type = res.headers.get("content-type") ?? "";
  const name = /html/.test(type) ? `${base}.html` : /pdf/.test(type) ? `${base}.pdf` : path.extname(u.pathname) ? base + path.extname(u.pathname) : `${base}.txt`;
  const item = await addKnowledge(bot, name, data, replace);
  sqlite().prepare("UPDATE kb_items SET text = ? WHERE bot = ? AND name = ?").run(`Source: ${url}\n\n${readKnowledge(bot, item.name, 0, Infinity)}`, bot, item.name);
  return item;
}

/** Keep a file the bot already has in its workspace (what it downloaded or wrote). The path must stay inside the workspace. */
export async function addKnowledgeFromWorkspace(bot: string, file: string): Promise<KbItem> {
  const root = fs.realpathSync(path.join(botDir(requireBot(bot)), "workspace"));
  const full = fs.realpathSync(path.resolve(root, file.replace(/^\/?workspace\//, "")));
  if (!full.startsWith(root + path.sep)) throw new Error("Only files inside /workspace can be kept");
  const st = fs.statSync(full);
  if (!st.isFile()) throw new Error("That is not a file");
  if (st.size > MAX_FILE) throw new Error("That file is over 50 MB");
  return addKnowledge(bot, path.basename(full), fs.readFileSync(full));
}

export function removeKnowledge(bot: string, name: string) {
  const n = safeName(name);
  const db = sqlite();
  db.transaction(() => {
    db.prepare("DELETE FROM kb_chunks WHERE bot = ? AND name = ?").run(bot, n);
    db.prepare("DELETE FROM kb_items WHERE bot = ? AND name = ?").run(requireBot(bot), n);
  })();
  const full = path.join(kbDir(bot), n);
  if (fs.existsSync(full) && fs.statSync(full).isFile()) fs.rmSync(full);
}

/** Exact passages that match the words of the query (all of them, else any of them), best first. */
export function searchKnowledge(bot: string, query: string, limit = 6): KbHit[] {
  const words = query.match(/[\p{L}\p{N}_]+/gu)?.map((w) => `"${w}"`) ?? [];
  if (words.length === 0) return [];
  const run = (q: string) =>
    sqlite()
      .prepare("SELECT name, idx, text FROM kb_chunks WHERE kb_chunks MATCH ? AND bot = ? ORDER BY rank LIMIT ?")
      .all(q, requireBot(bot), limit) as KbHit[];
  const all = run(words.join(" AND "));
  return all.length ? all : words.length > 1 ? run(words.join(" OR ")) : [];
}

/** An exact slice of a file's text, at most READ_MAX characters at a time. */
export function readKnowledge(bot: string, name: string, from = 0, to = READ_MAX): string {
  const row = sqlite().prepare("SELECT text FROM kb_items WHERE bot = ? AND name = ?").get(requireBot(bot), safeName(name)) as { text: string } | undefined;
  if (!row) throw new Error(`Nothing called "${name}" in the knowledge of ${bot}`);
  const start = Math.max(0, from);
  return row.text.slice(start, Math.min(row.text.length, to === Infinity ? Infinity : Math.min(to, start + READ_MAX)));
}

/** The index the bot carries in every prompt: what it has, not the contents. */
export function knowledgePrompt(bot: string): string {
  const items = listKnowledge(bot);
  if (items.length === 0) return "";
  const lines = items.slice(0, 60).map((i) => `- ${i.name} (${i.size < 1048576 ? `${Math.max(1, Math.round(i.size / 1024))} KB` : `${(i.size / 1048576).toFixed(1)} MB`}, ${new Date(i.addedAt).toISOString().slice(0, 10)}${i.chunks ? "" : ", no text"})`);
  return `# Knowledge (${items.length} item${items.length === 1 ? "" : "s"})\nDocuments kept for you, word for word. Use kb_search to find the exact passages and kb_read to read a file; quote them rather than recalling from memory. Use kb_add to keep something new (it asks the user) and kb_remove only when the user says so.\n${lines.join("\n")}${items.length > 60 ? `\n… and ${items.length - 60} more (search finds them too)` : ""}`;
}
