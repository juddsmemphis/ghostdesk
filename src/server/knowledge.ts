import { unzipSync, strFromU8 } from "fflate";
import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { botDir, requireBot } from "./brain";
import { sqlite } from "./db";

/**
 * Knowledge: a bot's permanent filing cabinet. Originals live in bots/<id>/kb/ and are never changed or summarised;
 * their text is indexed with SQLite full-text search so the bot can pull exact passages. The bot's computer does not
 * mount this folder: the only way a bot touches it is through the kb_* tools, and adding or removing asks the user.
 */
export type KbItem = { name: string; size: number; addedAt: number; chunks: number };
export type KbHit = { name: string; idx: number; text: string };

const CHUNK = 1200;
const MAX_FILE = 50 * 1024 * 1024;
export const kbDir = (bot: string) => path.join(botDir(requireBot(bot)), "kb");

/** A safe file name: the base name only, odd characters replaced. */
export const safeName = (name: string) => path.basename(name).replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "item";

const stripHtml = (html: string) =>
  html
    .replace(/<head[\s\S]*?<\/head>|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

const xmlText = (xml: string) => xml.replace(/<a:p>/g, "\n").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** The text of a file, by extension. Pictures, audio and video are kept but yield no text yet. */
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
    const files = unzipSync(new Uint8Array(data));
    const slides = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
    return slides.map((f, i) => `Slide ${i + 1}\n${xmlText(strFromU8(files[f]))}`).join("\n\n");
  }
  if (ext === ".html" || ext === ".htm") return stripHtml(data.toString("utf8"));
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp4", ".mp3", ".mov", ".zip"].includes(ext)) return "";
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

/** Keep a file forever: the original goes in the folder, its text into the index. Same name replaces. */
export async function addKnowledge(bot: string, rawName: string, data: Buffer): Promise<KbItem> {
  if (data.length > MAX_FILE) throw new Error("That file is over 50 MB");
  const name = safeName(rawName);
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

/** Keep a web page: the HTML is saved as the original, the readable text is indexed. */
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|\[::\]|169\.254\.\d+\.\d+|\[fe80:.*\])$/i;

export async function addKnowledgeUrl(bot: string, url: string): Promise<KbItem> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http(s) pages can be kept");
  if (LOCAL_HOST.test(u.hostname) || LOCAL_HOST.test(u.host)) throw new Error("Pages on this machine itself cannot be kept this way"); // the fetch runs on the host, so no reading its own services
  const res = await fetch(u, { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "GhostDesk" } });
  if (!res.ok) throw new Error(`The page answered ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_FILE) throw new Error("That page is over 50 MB");
  const title = /<title[^>]*>([^<]{1,80})/i.exec(data.toString("utf8", 0, 20_000))?.[1]?.trim();
  const base = (title || `${u.hostname}${u.pathname}`).replace(/[^\w.\- ()]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100) || u.hostname;
  const type = res.headers.get("content-type") ?? "";
  const name = /html/.test(type) ? `${base}.html` : /pdf/.test(type) ? `${base}.pdf` : path.extname(u.pathname) ? base + path.extname(u.pathname) : `${base}.txt`;
  const item = await addKnowledge(bot, name, data);
  sqlite().prepare("UPDATE kb_items SET text = ? WHERE bot = ? AND name = ?").run(`Source: ${url}\n\n` + readKnowledge(bot, name, 0, Infinity), bot, name);
  return item;
}

/** Keep a file the bot already has in its workspace (what it downloaded or wrote). The path must stay inside the workspace. */
export async function addKnowledgeFromWorkspace(bot: string, file: string): Promise<KbItem> {
  const root = fs.realpathSync(path.join(botDir(requireBot(bot)), "workspace"));
  const full = fs.realpathSync(path.resolve(root, file.replace(/^\/?workspace\//, "")));
  if (!full.startsWith(root + path.sep)) throw new Error("Only files inside /workspace can be kept");
  return addKnowledge(bot, path.basename(full), fs.readFileSync(full));
}

export function removeKnowledge(bot: string, name: string) {
  const n = safeName(name);
  const db = sqlite();
  db.transaction(() => {
    db.prepare("DELETE FROM kb_chunks WHERE bot = ? AND name = ?").run(bot, n);
    db.prepare("DELETE FROM kb_items WHERE bot = ? AND name = ?").run(requireBot(bot), n);
  })();
  fs.rmSync(path.join(kbDir(bot), n), { force: true });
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

/** An exact slice of a file's text. */
export function readKnowledge(bot: string, name: string, from = 0, to = 8000): string {
  const row = sqlite().prepare("SELECT text FROM kb_items WHERE bot = ? AND name = ?").get(requireBot(bot), safeName(name)) as { text: string } | undefined;
  if (!row) throw new Error(`Nothing called "${name}" in the knowledge of ${bot}`);
  return row.text.slice(Math.max(0, from), Math.min(row.text.length, to));
}

/** The index the bot carries in every prompt: what it has, not the contents. */
export function knowledgePrompt(bot: string): string {
  const items = listKnowledge(bot);
  if (items.length === 0) return "";
  const lines = items.slice(0, 80).map((i) => `- ${i.name} (${i.size < 1048576 ? `${Math.max(1, Math.round(i.size / 1024))} KB` : `${(i.size / 1048576).toFixed(1)} MB`}, ${new Date(i.addedAt).toISOString().slice(0, 10)}${i.chunks ? "" : ", no text"})`);
  return `# Knowledge (${items.length} item${items.length === 1 ? "" : "s"})\nDocuments kept for you, word for word. Use kb_search to find the exact passages and kb_read to read a file; quote them rather than recalling from memory. Use kb_add to keep something new (it asks the user) and kb_remove only when the user says so.\n${lines.join("\n")}${items.length > 80 ? `\n… and ${items.length - 80} more (search finds them too)` : ""}`;
}
