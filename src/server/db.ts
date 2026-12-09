import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { UIMessage } from "ai";
import { chats, settings } from "./schema";

const g = globalThis as unknown as { __db?: ReturnType<typeof drizzle>; __sqlite?: Database.Database };

function open() {
  const file = path.resolve(process.env.DATABASE_PATH || "data/ghostdesk.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 3000");
  // shortcut: inline CREATE TABLE instead of drizzle-kit migrations; add migrations when a table needs altering.
  sqlite.exec(`CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, messages TEXT NOT NULL, updated_at INTEGER NOT NULL);
               CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
               CREATE TABLE IF NOT EXISTS kb_items (bot TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, added_at INTEGER NOT NULL, chunks INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (bot, name));
               CREATE VIRTUAL TABLE IF NOT EXISTS kb_chunks USING fts5(bot UNINDEXED, name UNINDEXED, idx UNINDEXED, text);
               CREATE TABLE IF NOT EXISTS kb_vectors (bot TEXT NOT NULL, name TEXT NOT NULL, idx INTEGER NOT NULL, model TEXT NOT NULL, vec BLOB NOT NULL, PRIMARY KEY (bot, name, idx));`);
  g.__sqlite = sqlite;
  return drizzle(sqlite);
}

const db = () => (g.__db ??= open());
/** The raw connection, for the full-text search tables drizzle does not model. */
export const sqlite = () => (db(), g.__sqlite!);

export function loadChat(id: string): { messages: UIMessage[]; updatedAt: number } {
  const row = db().select().from(chats).where(eq(chats.id, id)).get();
  return row ? { messages: JSON.parse(row.messages) as UIMessage[], updatedAt: row.updatedAt } : { messages: [], updatedAt: 0 };
}

export function saveChat(id: string, messages: UIMessage[]) {
  const row = { id, messages: JSON.stringify(messages), updatedAt: Date.now() };
  db().insert(chats).values(row).onConflictDoUpdate({ target: chats.id, set: row }).run();
}

/**
 * Combine what the browser (or a background run) holds with what is stored, by message id: stored order wins,
 * known ids take the incoming version, new ids are appended. Stops a slow chat from erasing a routine's result.
 */
export function mergeMessages(stored: UIMessage[], incoming: UIMessage[]): UIMessage[] {
  const next = new Map(incoming.map((m) => [m.id, m]));
  const out = stored.map((m) => next.get(m.id) ?? m);
  const have = new Set(stored.map((m) => m.id));
  // New messages get a save time (`at`), which the nightly digest uses to find today's activity.
  const fresh = incoming.filter((m) => !have.has(m.id)).map((m) => ({ ...m, at: (m as { at?: number }).at ?? Date.now() }));
  return out.concat(fresh);
}

/** Read-merge-write in one synchronous step (better-sqlite3 is sync), so concurrent runs cannot interleave. */
export function mergeChat(id: string, incoming: UIMessage[]) {
  saveChat(id, mergeMessages(loadChat(id).messages, incoming));
}

export const getSetting = (key: string) => db().select().from(settings).where(eq(settings.key, key)).get()?.value;
export const setSetting = (key: string, value: string) =>
  void db().insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
