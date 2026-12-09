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
const templatesRoot = () => path.resolve("templates");
const DEFAULT_TEMPLATE = "default";

/** Personality templates: every folder under templates/ with a SOUL.md. "default" first. */
export function listTemplates(): string[] {
  const names = fs
    .readdirSync(templatesRoot(), { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z]+$/.test(d.name) && fs.existsSync(path.join(templatesRoot(), d.name, "SOUL.md")))
    .map((d) => d.name);
  return [DEFAULT_TEMPLATE, ...names.filter((n) => n !== DEFAULT_TEMPLATE).sort()];
}

/** Turn a display name ("Research Bot") into a bot id ("research-bot"). */
export const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);

/** Directory of a bot. The id is validated here, so no caller can path-traverse out of the bots folder. */
export function botDir(id: string): string {
  if (!isBotId(id)) throw new Error("Invalid bot id (use a-z, 0-9, - and _, up to 32 characters)");
  return path.join(botsRoot(), id);
}

export const botExists = (id: string) => isBotId(id) && fs.existsSync(botDir(id));

/** Seed any missing brain file of an existing bot: SOUL.md from the chosen template, the rest from templates/default. */
function seed(id: string, template = DEFAULT_TEMPLATE) {
  if (!listTemplates().includes(template)) throw new Error(`Unknown template "${template}"`);
  fs.mkdirSync(botDir(id), { recursive: true });
  for (const f of BRAIN_FILES) {
    const dest = path.join(botDir(id), f);
    if (fs.existsSync(dest)) continue;
    const own = path.join(templatesRoot(), template, f);
    fs.copyFileSync(fs.existsSync(own) ? own : path.join(templatesRoot(), DEFAULT_TEMPLATE, f), dest);
  }
}

/** Bot ids on disk, "default" first. The default bot is created on first use. */
export function listBots(): string[] {
  if (!fs.existsSync(botDir(DEFAULT_BOT))) seed(DEFAULT_BOT);
  const ids = fs.readdirSync(botsRoot(), { withFileTypes: true }).filter((d) => d.isDirectory() && isBotId(d.name)).map((d) => d.name);
  return [DEFAULT_BOT, ...ids.filter((i) => i !== DEFAULT_BOT).sort()];
}

/** What a template's `{{marker}}` placeholders can be filled with when a bot is created (see the Client template). */
export type Answers = { client?: string; business?: string; tribal?: string; scar?: string; wildcard?: string };
const ANSWER_MAX = 3000;
const NOT_YET = "- (not captured yet: add it under Brain, Soul)";

/** Each line the user wrote becomes one bullet, verbatim, so their own words end up in the rules. */
const bullets = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (l.startsWith("- ") ? l : `- ${l}`))
    .join("\n");

/** Fill the {{markers}} in a new bot's SOUL.md. Missing answers leave a visible "not captured yet" line; nothing is guessed. */
function fillAnswers(id: string, a: Answers) {
  const file = path.join(botDir(id), "SOUL.md");
  const soul = fs.readFileSync(file, "utf8");
  if (!soul.includes("{{")) return;
  // One pass with a function: an answer containing "$" or "{{scar}}" is inserted as plain text and never substituted again.
  const filled = soul.replace(/\{\{(client|business|tribal|scar|wildcard)\}\}/g, (_m, key: keyof Answers) => {
    const given = (a[key] ?? "").trim().slice(0, ANSWER_MAX);
    return key === "client" ? given.replace(/\s+/g, " ").slice(0, 80) || id : given ? bullets(given) : NOT_YET; // the name stays one short line, so it cannot add headings
  });
  fs.writeFileSync(file, filled);
}

export function createBot(id: string, template = DEFAULT_TEMPLATE, answers: Answers = {}) {
  if (botExists(id)) throw new Error(`Bot "${id}" already exists`);
  seed(id, template);
  fillAnswers(id, answers);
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

/** One dated line per note; archiveMemory in knowledge.ts recognises exactly this shape, so change both together. */
export function appendMemory(bot: string, note: string) {
  const cur = readBrain(bot, "MEMORY.md");
  const date = new Date().toISOString().slice(0, 10);
  writeBrain(bot, "MEMORY.md", `${cur}${cur.endsWith("\n") ? "" : "\n"}- ${date}: ${note.replace(/\s+/g, " ").trim()}\n`);
}

export const TEAM_FILE = "TEAM.md";
export const PROTOCOL_FILE = "PROTOCOL.md";
/** Files in the bots root that every bot reads: the shared Team notes and the operating protocol. */
export type SharedFile = typeof TEAM_FILE | typeof PROTOCOL_FILE;
const teamPath = () => path.join(botsRoot(), TEAM_FILE);
const protocolPath = () => path.join(botsRoot(), PROTOCOL_FILE);

/** The operating protocol every bot reads first, at bots/PROTOCOL.md; copied from templates/PROTOCOL.md on first use. */
export function readProtocol(): string {
  if (!fs.existsSync(protocolPath())) {
    fs.mkdirSync(botsRoot(), { recursive: true });
    fs.copyFileSync(path.join(templatesRoot(), PROTOCOL_FILE), protocolPath());
  }
  return fs.readFileSync(protocolPath(), "utf8");
}
export function writeProtocol(text: string) {
  fs.mkdirSync(botsRoot(), { recursive: true });
  fs.writeFileSync(protocolPath(), text);
}

/** Notes every bot reads, kept at bots/TEAM.md. Empty until someone shares something. */
export const readTeam = () => (fs.existsSync(teamPath()) ? fs.readFileSync(teamPath(), "utf8") : "");
export function writeTeam(text: string) {
  fs.mkdirSync(botsRoot(), { recursive: true });
  fs.writeFileSync(teamPath(), text);
}
export function appendTeam(bot: string, note: string) {
  const cur = readTeam();
  const date = new Date().toISOString().slice(0, 10);
  writeTeam(`${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}- ${date} ${bot}: ${note.replace(/\s+/g, " ").trim()}\n`);
}

/** The bot's system prompt is rebuilt from disk on every message, so disk edits apply immediately. Team notes come last. */
export function systemPrompt(bot: string) {
  const own = BRAIN_FILES.map((f) => readBrain(bot, f).trim()).join("\n\n---\n\n");
  const team = readTeam().trim();
  return team ? `${own}\n\n---\n\n# Team notes (shared by every bot on this desk)\n\n${team}` : own;
}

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

/** TEAM.md and PROTOCOL.md live in the bots root, not in a bot folder; their changes are reported with bot "*" (everyone). */
function watchTeam() {
  const watched = (g.__brainWatched ??= new Set());
  const dir = botsRoot();
  if (watched.has(dir)) return;
  watched.add(dir);
  const timers = new Map<string, NodeJS.Timeout>();
  fs.watch(dir, (_evt, name) => {
    if (name !== TEAM_FILE && name !== PROTOCOL_FILE) return;
    clearTimeout(timers.get(name));
    timers.set(name, setTimeout(() => bus().emit("change", "*", name), 60));
  }).unref();
}

/** Subscribe to on-disk changes of any bot's brain files (and the shared files, as bot "*"). Returns an unsubscribe function. */
export function watchBrain(cb: (bot: string, f: BrainFile | SharedFile) => void): () => void {
  for (const id of listBots()) watchDir(id);
  watchTeam();
  bus().on("change", cb);
  return () => bus().off("change", cb);
}
