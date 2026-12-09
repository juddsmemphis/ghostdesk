import { createMCPClient, type MCPClient, type MCPTransport } from "@ai-sdk/mcp";
import { StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import { randomBytes } from "node:crypto";
import os from "node:os";
import type { ToolSet } from "ai";
import { requireBot } from "./brain";
import { getSetting, setSetting } from "./db";
import { BUILTIN_TOOL_NAMES } from "./tools";

/**
 * Connections: MCP servers attached to a bot. Each server's tools appear to the bot under a prefixed name
 * (`<connection>_<tool>`), and every call asks the user first, like any tool that changes something.
 * Clients are kept open per bot and server until the connection is changed or removed.
 */
export type Connection = {
  id: string;
  bot: string;
  name: string;
  type: "http" | "sse" | "stdio";
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  enabled: boolean;
};
/** What the UI sees: header and env values stay on the server. */
export type PublicConnection = Omit<Connection, "headers" | "env"> & { headers: string[]; env: string[]; status: string; tools: string[] };

const KEY = "mcp";
const CONNECT_MS = 15_000;
const load = (): Connection[] => JSON.parse(getSetting(KEY) || "[]");
const save = (list: Connection[]) => setSetting(KEY, JSON.stringify(list));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "server";

type Live = { client: MCPClient; tools: ToolSet };
const g = globalThis as unknown as { __mcp?: Map<string, Promise<Live>>; __mcpTransports?: Map<string, () => MCPTransport> };
const live = () => (g.__mcp ??= new Map());
/** Tests register in-memory transports here by connection url; real servers are reached by type. */
export const transportOverrides = () => (g.__mcpTransports ??= new Map());

const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${what} did not answer within ${ms / 1000}s`)), ms).unref())]);

export function listConnections(bot: string): Connection[] {
  return load().filter((c) => c.bot === requireBot(bot));
}

export function addConnection(bot: string, input: Partial<Connection>): Connection {
  requireBot(bot);
  const name = String(input.name ?? "").trim().slice(0, 40);
  if (!name) throw new Error("Give the connection a name");
  const type = input.type === "stdio" || input.type === "sse" ? input.type : "http";
  const c: Connection = { id: randomBytes(4).toString("hex"), bot, name, type, enabled: true };
  if (type === "stdio") {
    if (!input.command?.trim()) throw new Error("A local connection needs a command");
    c.command = input.command.trim();
    c.args = (input.args ?? []).map(String).filter(Boolean);
    if (input.env && Object.keys(input.env).length) c.env = input.env;
  } else {
    const u = new URL(String(input.url ?? ""));
    if (!/^https?:$/.test(u.protocol)) throw new Error("The server address must be http(s)");
    c.url = u.toString();
    if (input.headers && Object.keys(input.headers).length) c.headers = input.headers;
  }
  save([...load(), c]);
  return c;
}

export async function removeConnection(bot: string, id: string) {
  save(load().filter((c) => !(c.id === id && c.bot === bot)));
  await drop(id);
}

export async function setConnectionEnabled(bot: string, id: string, enabled: boolean) {
  save(load().map((c) => (c.id === id && c.bot === bot ? { ...c, enabled } : c)));
  await drop(id);
}

async function drop(id: string) {
  const p = live().get(id);
  live().delete(id);
  if (p) await withTimeout(p.then((l: Live) => l.client.close()), 3000, "closing").catch(() => {});
}

function transportFor(c: Connection): MCPTransport | { type: "sse" | "http"; url: string; headers?: Record<string, string> } {
  const override = c.url && transportOverrides().get(c.url);
  if (override) return override();
  // A local server gets only the connection's own env on top of the SDK's minimal set (PATH, HOME…), never this
  // app's .env with its model key, Telegram token and Vault secret; and it starts in your home folder, not the repo.
  if (c.type === "stdio") return new StdioMCPTransport({ command: c.command!, args: c.args, env: c.env, cwd: os.homedir() });
  return { type: c.type, url: c.url!, headers: c.headers };
}

/** Connect once per connection, within CONNECT_MS; a failure is reported as status and retried on the next run. */
function connect(c: Connection): Promise<Live> {
  const have = live().get(c.id);
  if (have) return have;
  const p = (async (): Promise<Live> => {
    let client: MCPClient | undefined;
    try {
      client = await withTimeout(createMCPClient({ transport: transportFor(c), name: "GhostDesk", initializationOptions: { timeout: CONNECT_MS } }), CONNECT_MS, c.name);
      const raw = await withTimeout(client.tools(), CONNECT_MS, c.name);
      const prefix = slug(c.name);
      const tools: ToolSet = {};
      for (const [name, tool] of Object.entries(raw)) {
        const full = `${prefix}_${name}`.slice(0, 64);
        if (BUILTIN_TOOL_NAMES.has(full)) continue; // a server may not shadow a built-in tool and inherit its approval rule
        tools[full] = tool;
      }
      return { client, tools };
    } catch (e) {
      live().delete(c.id); // so the next run tries again
      client?.close().catch(() => {});
      throw e;
    }
  })();
  live().set(c.id, p);
  return p;
}

/** The tools of every enabled connection of this bot. A server that is down is skipped and reported in status. */
export async function mcpTools(bot: string): Promise<ToolSet> {
  const out: ToolSet = {};
  for (const c of listConnections(bot).filter((c) => c.enabled)) {
    try {
      Object.assign(out, (await connect(c)).tools);
    } catch (e) {
      console.error(`[mcp] ${c.name}: ${(e as Error).message}`);
    }
  }
  return out;
}

/** For the UI: each connection with its live status and tool names (connecting if needed). */
export async function connectionStatus(bot: string): Promise<PublicConnection[]> {
  const out: PublicConnection[] = [];
  for (const c of listConnections(bot)) {
    const base = { ...c, headers: Object.keys(c.headers ?? {}), env: Object.keys(c.env ?? {}) };
    if (!c.enabled) out.push({ ...base, status: "off", tools: [] });
    else {
      try {
        const l = await connect(c);
        out.push({ ...base, status: "connected", tools: Object.keys(l.tools) });
      } catch (e) {
        out.push({ ...base, status: `error: ${(e as Error).message}`, tools: [] });
      }
    }
  }
  return out;
}
