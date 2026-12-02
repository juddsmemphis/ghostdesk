import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

export const BRAIN_FILES = ["SOUL.md", "MEMORY.md", "ROUTINES.md"] as const;
export type BrainFile = (typeof BRAIN_FILES)[number];

// Whitelist only: a file name from a URL never reaches the filesystem unchecked.
export const isBrainFile = (n: string): n is BrainFile => (BRAIN_FILES as readonly string[]).includes(n);

export const DEFAULT_BOT = "default";
const BOT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const isBotId = (id: string) => BOT_ID_RE.test(id);

const botsRoot = () => path.resolve(process.env.BOTS_DIR || "bots");
const templateDir = () => path.resolve("templates", "default");

/** Directory of a bot. The id is validated here, so no caller can path-traverse out of the bots folder. */
export function botDir(id: string): string {
  if (!isBotId(id)) throw new Error("Invalid bot id (use a-z, 0-9, - and _, up to 32 characters)");
  return path.join(botsRoot(), id);
}

export const botExists = (id: string) => isBotId(id) && fs.existsSync(botDir(id));

/** Seed any missing brain file of an existing bot from templates/default. */
function seed(id: string) {
  fs.mkdirSync(botDir(id), { recursive: true });
  for (const f of BRAIN_FILES) {
    const dest = path.join(botDir(id), f);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(templateDir(), f), dest);
  }
}

/** Bot ids on disk, "default" first. The default bot is created on first use. */
export function listBots(): string[] {
  if (!fs.existsSync(botDir(DEFAULT_BOT))) seed(DEFAULT_BOT);
  const ids = fs.readdirSync(botsRoot(), { withFileTypes: true }).filter((d) => d.isDirectory() && isBotId(d.name)).map((d) => d.name);
  return [DEFAULT_BOT, ...ids.filter((i) => i !== DEFAULT_BOT).sort()];
}

export function createBot(id: string) {
  if (botExists(id)) throw new Error(`Bot "${id}" already exists`);
  seed(id);
  fs.mkdirSync(path.join(botDir(id), "workspace"), { recursive: true });
  watchDir(id); // function declarations hoist, so this works before the definition below
}

/** Throws unless the bot exists. Reads and writes go through this so a typo never creates a bot by accident. */
export function requireBot(id: string): string {
  if (id === DEFAULT_BOT) listBots();
  if (!botExists(id)) throw new Error(`Unknown bot "${id}"`);
  return id;
}

export function readBrain(bot: string, f: BrainFile): string {
  requireBot(bot);
  seed(bot);
  return fs.readFileSync(path.join(botDir(bot), f), "utf8");
}

export function writeBrain(bot: string, f: BrainFile, text: string) {
  requireBot(bot);
  seed(bot);
  fs.writeFileSync(path.join(botDir(bot), f), text);
}

export function appendMemory(bot: string, note: string) {
  const cur = readBrain(bot, "MEMORY.md");
  const date = new Date().toISOString().slice(0, 10);
  writeBrain(bot, "MEMORY.md", `${cur}${cur.endsWith("\n") ? "" : "\n"}- ${date}: ${note.replace(/\s+/g, " ").trim()}\n`);
}

/** The bot's system prompt is rebuilt from disk on every message, so disk edits apply immediately. */
export const systemPrompt = (bot: string) => BRAIN_FILES.map((f) => readBrain(bot, f).trim()).join("\n\n---\n\n");

// One watcher per bot folder, all feeding one bus (kept on globalThis so dev hot-reload doesn't leak watchers).
const g = globalThis as unknown as { __brainBus?: EventEmitter; __brainWatched?: Set<string> };

function bus(): EventEmitter {
  return (g.__brainBus ??= new EventEmitter().setMaxListeners(0));
}

function watchDir(bot: string) {
  const watched = (g.__brainWatched ??= new Set());
  const dir = botDir(bot);
  if (watched.has(dir)) return;
  watched.add(dir);
  const timers = new Map<string, NodeJS.Timeout>();
  fs.watch(dir, (_evt, name) => {
    if (!name || !isBrainFile(name)) return;
    clearTimeout(timers.get(name)); // editors fire several events per save
    timers.set(name, setTimeout(() => bus().emit("change", bot, name), 60));
  }).unref(); // a watcher alone must not keep the process (or a test run) alive
}

/** Subscribe to on-disk changes of any bot's brain files. Returns an unsubscribe function. */
export function watchBrain(cb: (bot: string, f: BrainFile) => void): () => void {
  for (const id of listBots()) watchDir(id);
  bus().on("change", cb);
  return () => bus().off("change", cb);
}
