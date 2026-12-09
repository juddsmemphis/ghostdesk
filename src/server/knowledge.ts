import { unzipSync, strFromU8 } from "fflate";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { embed, embedMany, type EmbeddingModel } from "ai";
import { botDir, readBrain, requireBot, writeBrain } from "./brain";
import { sqlite } from "./db";
import { describeMedia, MEDIA_TYPES } from "./media";
import { embedModelId, resolveEmbedding } from "./models";

/**
 * Knowledge: a bot's permanent filing cabinet. Originals live in bots/<id>/kb/ and are never changed or summarised;
 * their text is indexed with SQLite full-text search so the bot can pull exact passages. The bot's computer does not
 * mount this folder: the only way a bot touches it is through the kb_* tools, and adding or removing asks the user.
 */
export type KbItem = { name: string; size: number; addedAt: number; chunks: number };
/** `how` says whether the passage matched the words of the query (exact) or its meaning (an embedding neighbour). */
export type KbHit = { name: string; idx: number; text: string; how?: "exact" | "meaning" };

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

/** Tests put a fake embedding model here; otherwise the configured one is used, or none. */
export const embedOverride: { model?: EmbeddingModel } = {};
type Embedder = { model: EmbeddingModel; id: string };
async function embeddingModel(): Promise<Embedder | null> {
  if (embedOverride.model) return { model: embedOverride.model, id: "test" };
  const id = await embedModelId();
  return id ? { model: resolveEmbedding(id), id } : null;
}
const EMBED_BATCH = 64; // passages per request: a 50 MB text file would otherwise go up in one call
const EMBED_TIMEOUT = 60_000;

const toBlob = (v: number[]) => Buffer.from(new Float32Array(v).buffer);
const fromBlob = (b: Buffer) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
const cosine = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length && i < b.length; i++) (dot += a[i] * b[i]), (na += a[i] * a[i]), (nb += b[i] * b[i]);
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

/** Meaning vectors for every passage of one item, so a search can find it by sense and not only by its words. */
async function embedItem(bot: string, name: string, parts: string[], embedder?: Embedder | null) {
  const m = embedder === undefined ? await embeddingModel() : embedder;
  const db = sqlite();
  db.prepare("DELETE FROM kb_vectors WHERE bot = ? AND name = ?").run(bot, name);
  if (!m || parts.length === 0) return;
  const vectors: number[][] = [];
  for (let start = 0; start < parts.length; start += EMBED_BATCH) {
    const { embeddings } = await embedMany({ model: m.model, values: parts.slice(start, start + EMBED_BATCH), abortSignal: AbortSignal.timeout(EMBED_TIMEOUT) });
    vectors.push(...embeddings);
  }
  // saved only once every batch is in, so a half-embedded item never looks finished to the backfill
  const ins = db.prepare("INSERT INTO kb_vectors (bot, name, idx, model, vec) VALUES (?, ?, ?, ?, ?)");
  db.transaction(() => vectors.forEach((e, i) => ins.run(bot, name, i, m.id, toBlob(e))))();
}

/**
 * Items kept before meaning search existed, while no embedding model was set, or under a different embedding model
 * get their vectors at startup, from the very passages the exact index holds so the two line up.
 */
export async function backfillEmbeddings(bots: string[]) {
  const m = await embeddingModel().catch(() => null);
  if (!m) return;
  const db = sqlite();
  let failures = 0;
  for (const bot of bots) {
    const missing = db
      .prepare("SELECT name FROM kb_items WHERE bot = ? AND chunks > 0 AND NOT EXISTS (SELECT 1 FROM kb_vectors v WHERE v.bot = kb_items.bot AND v.name = kb_items.name AND v.model = ?)")
      .all(bot, m.id) as { name: string }[];
    if (missing.length) console.log(`[kb] ${bot}: sending ${missing.length} kept item(s) to ${m.id} for meaning search (EMBED_MODEL=off to stop this)`);
    for (const { name } of missing) {
      const parts = (db.prepare("SELECT text FROM kb_chunks WHERE bot = ? AND name = ? ORDER BY idx").all(bot, name) as { text: string }[]).map((r) => r.text);
      try {
        await embedItem(bot, name, parts, m);
        failures = 0;
        console.log(`[kb] meaning index added for ${bot}/${name}`);
      } catch (e) {
        console.error(`[kb] meaning index for ${bot}/${name}: ${(e as Error).message}`);
        if (++failures >= 3) return; // the model is not answering; the rest waits for the next start
      }
    }
  }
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
  const item = index(bot, name, data.length, text);
  try {
    await embedItem(bot, name, chunk(text));
  } catch (e) {
    console.error(`[kb] meaning index for ${name}: ${(e as Error).message}`); // exact search still works without it
  }
  return item;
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
    db.prepare("DELETE FROM kb_vectors WHERE bot = ? AND name = ?").run(bot, n);
    db.prepare("DELETE FROM kb_items WHERE bot = ? AND name = ?").run(requireBot(bot), n);
  })();
  const full = path.join(kbDir(bot), n);
  if (fs.existsSync(full) && fs.statSync(full).isFile()) fs.rmSync(full);
}

const STOP = new Set("a an the is are was were be been of to in on at for and or but when what how why who which do does did it its my our your their we you i he she they this that these those with from by as if then than so not no yes can could would should will have has had about into over under up down".split(" "));

/** Exact passages that match the words of the query (all of them, else any of them), best first. Filler words are ignored. */
export function exactSearch(bot: string, query: string, limit = 6): KbHit[] {
  const words = (query.match(/[\p{L}\p{N}_]+/gu) ?? []).filter((w) => !STOP.has(w.toLowerCase())).map((w) => `"${w}"`);
  if (words.length === 0) return [];
  const run = (q: string) =>
    (sqlite().prepare("SELECT name, idx, text FROM kb_chunks WHERE kb_chunks MATCH ? AND bot = ? ORDER BY rank LIMIT ?").all(q, requireBot(bot), limit) as KbHit[]).map((h) => ({ ...h, how: "exact" as const }));
  const all = run(words.join(" AND "));
  return all.length ? all : words.length > 1 ? run(words.join(" OR ")) : [];
}

const MEANING_MIN = 0.3;

/**
 * Exact matches first, then passages that mean the same thing (nearest embedding neighbours), so "bill due" finds
 * "the invoice is due" too. Without an embedding model it is exact search alone.
 */
export async function searchKnowledge(bot: string, query: string, limit = 6): Promise<KbHit[]> {
  const exact = exactSearch(bot, query, limit);
  const want = Math.max(2, limit - exact.length);
  let m: Embedder | null = null;
  try {
    m = await embeddingModel();
  } catch {}
  if (!m) return exact;
  const db = sqlite();
  // shortcut: every vector of the bot is scored in memory (about 16 KB a passage), fine to a few thousand passages; move to sqlite-vec past that
  const rows = db.prepare("SELECT name, idx, vec FROM kb_vectors WHERE bot = ? AND model = ?").all(requireBot(bot), m.id) as { name: string; idx: number; vec: Buffer }[];
  if (rows.length === 0) return exact;
  let q: number[];
  try {
    q = (await embed({ model: m.model, value: query, abortSignal: AbortSignal.timeout(EMBED_TIMEOUT) })).embedding;
  } catch {
    return exact;
  }
  const seen = new Set(exact.map((h) => `${h.name}#${h.idx}`));
  const near = rows
    .map((r) => ({ r, score: cosine(q, fromBlob(r.vec)) }))
    .filter((x) => x.score >= MEANING_MIN && !seen.has(`${x.r.name}#${x.r.idx}`))
    .sort((a, b) => b.score - a.score)
    .slice(0, want);
  const text = db.prepare("SELECT text FROM kb_chunks WHERE bot = ? AND name = ? AND idx = ?");
  const meaning = near.flatMap(({ r }) => {
    const row = text.get(bot, r.name, r.idx) as { text: string } | undefined;
    return row ? [{ name: r.name, idx: r.idx, text: row.text, how: "meaning" as const }] : [];
  });
  return [...exact, ...meaning];
}

/** An exact slice of a file's text, at most READ_MAX characters at a time. */
export function readKnowledge(bot: string, name: string, from = 0, to = READ_MAX): string {
  const row = sqlite().prepare("SELECT text FROM kb_items WHERE bot = ? AND name = ?").get(requireBot(bot), safeName(name)) as { text: string } | undefined;
  if (!row) throw new Error(`Nothing called "${name}" in the knowledge of ${bot}`);
  const start = Math.max(0, from);
  return row.text.slice(start, Math.min(row.text.length, to === Infinity ? Infinity : Math.min(to, start + READ_MAX)));
}

/** The index the bot carries in every prompt: what it has, not the contents. */
const MEMORY_MAX = 6000; // characters of MEMORY.md carried in every prompt before the oldest notes move out
const MEMORY_KEEP = 3000;
export const MEMORY_NOTE = "Older notes live in Knowledge as memory-archive-*.md; kb_search finds them word for word.";

/**
 * MEMORY.md rides along in every prompt, so it cannot grow forever. Past MEMORY_MAX characters the oldest dated notes
 * (the lines `remember` writes) move word for word into Knowledge, as memory-archive-<month>.md, until the file is back
 * under MEMORY_KEEP. Nothing is summarised; headings, your own prose and your own bullets stay put. Returns the archive's name, or null.
 */
const NOTE_LINE = /^- \d{4}-\d{2}-\d{2}: /; // what appendMemory writes; bullets you wrote by hand never move
const archiving = new Set<string>();
export async function archiveMemory(bot: string): Promise<string | null> {
  const cur = readBrain(bot, "MEMORY.md");
  if (cur.length <= MEMORY_MAX || archiving.has(bot)) return null;
  archiving.add(bot);
  try {
    const moved: string[] = [];
    let size = cur.length;
    for (const line of cur.split("\n")) if (size > MEMORY_KEEP && NOTE_LINE.test(line)) (moved.push(line), (size -= line.length + 1));
    if (moved.length === 0) return null;
    const month = new Date().toISOString().slice(0, 7);
    const name = `memory-archive-${month}.md`;
    const file = path.join(kbDir(bot), name);
    const prior = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\n*$/, "\n\n") : `# Memory archive, ${month}\n\nNotes moved here word for word from MEMORY.md when it grew long.\n\n`;
    await addKnowledge(bot, name, Buffer.from(prior + moved.join("\n\n") + "\n"), true); // a note per paragraph, so passages split between notes
    // Re-read now: a note saved while the archive was being written must survive, so only the moved lines are taken out.
    const left = [...moved];
    const keep = readBrain(bot, "MEMORY.md").split("\n").filter((l) => {
      const i = left.indexOf(l);
      return i === -1 || (left.splice(i, 1), false);
    });
    if (!keep.includes(MEMORY_NOTE)) {
      const first = keep.findIndex((l) => NOTE_LINE.test(l));
      keep.splice(first === -1 ? keep.length : first, 0, MEMORY_NOTE, "");
    }
    writeBrain(bot, "MEMORY.md", keep.join("\n"));
    return name;
  } finally {
    archiving.delete(bot);
  }
}

export function knowledgePrompt(bot: string): string {
  const items = listKnowledge(bot);
  if (items.length === 0) return "";
  const lines = items.slice(0, 60).map((i) => `- ${i.name} (${i.size < 1048576 ? `${Math.max(1, Math.round(i.size / 1024))} KB` : `${(i.size / 1048576).toFixed(1)} MB`}, ${new Date(i.addedAt).toISOString().slice(0, 10)}${i.chunks ? "" : ", no text"})`);
  return `# Knowledge (${items.length} item${items.length === 1 ? "" : "s"})\nDocuments kept for you, word for word. Use kb_search to find the exact passages and kb_read to read a file; quote them rather than recalling from memory. Use kb_add to keep something new (it asks the user) and kb_remove only when the user says so.\n${lines.join("\n")}${items.length > 60 ? `\n… and ${items.length - 60} more (search finds them too)` : ""}`;
}
