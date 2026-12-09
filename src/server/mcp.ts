import { auth, createMCPClient, UnauthorizedError, type MCPClient, type MCPTransport } from "@ai-sdk/mcp";
import { StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import { randomBytes } from "node:crypto";
import os from "node:os";
import type { ToolSet } from "ai";
import { requireBot } from "./brain";
import { getSetting, setSetting } from "./db";
import { clearAuth, oauthProvider, patchAuth, presetClient, readAuth } from "./mcp-oauth";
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
  /** Signs in through the browser ("Allow access"); the tokens live encrypted in mcp-oauth, never here. */
  oauth?: boolean;
  enabled: boolean;
};
/** What a new connection may carry on top of a Connection: a client id (and secret) for services that do not register clients automatically. */
export type NewConnection = Partial<Connection> & { clientId?: string; clientSecret?: string };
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

export function addConnection(bot: string, input: NewConnection): Connection {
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
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if ((input.oauth === true || (input.headers && Object.keys(input.headers).length)) && u.protocol !== "https:" && !local) throw new Error("A connection that sends a sign-in or token must use https");
    c.url = u.toString();
    if (input.headers && Object.keys(input.headers).length) c.headers = input.headers;
    if (input.oauth === true) {
      c.oauth = true;
      const id = String(input.clientId ?? "").trim();
      if (id) presetClient(c.id, id, String(input.clientSecret ?? "").trim() || undefined);
    }
  }
  save([...load(), c]);
  return c;
}

export async function removeConnection(bot: string, id: string) {
  const mine = load().some((c) => c.id === id && c.bot === bot);
  save(load().filter((c) => !(c.id === id && c.bot === bot)));
  if (mine) clearAuth(id);
  await drop(id);
}

const find = (bot: string, id: string) => {
  const c = load().find((x) => x.id === id && x.bot === requireBot(bot));
  if (!c?.oauth || !c.url) throw new Error("That connection does not sign in through the browser");
  return c;
};

/** Begin "Allow access": returns the service's sign-in address to open, or null when the connection is already signed in. */
export async function startSignIn(bot: string, id: string, origin: string): Promise<string | null> {
  const c = find(bot, id);
  patchAuth(id, { redirect: `${origin}/api/mcp/oauth/callback`, authUrl: undefined });
  if ((await auth(oauthProvider(id), { serverUrl: c.url! })) === "AUTHORIZED") {
    await drop(id);
    return null;
  }
  const url = readAuth(id).authUrl;
  if (!url) throw new Error("The service did not give a sign-in address");
  const u = new URL(url);
  if (!(u.protocol === "https:" || (u.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)))) throw new Error("The service's sign-in address is not secure (https)");
  return url;
}

/** The browser came back with a code. Only a sign-in this desk started (matching state) is accepted. */
export async function finishSignIn(code: string, state: string): Promise<{ bot: string; name: string }> {
  const c = load().find((x) => x.oauth && state && readAuth(x.id).state === state);
  if (!c?.url) throw new Error("That sign-in was not started from this desk, or it already finished");
  const r = await auth(oauthProvider(c.id), { serverUrl: c.url, authorizationCode: code, callbackState: state });
  if (r !== "AUTHORIZED") throw new Error("The service did not accept the sign-in");
  patchAuth(c.id, { state: undefined, verifier: undefined, authUrl: undefined });
  await drop(c.id);
  return { bot: c.bot, name: c.name };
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
  return { type: c.type, url: c.url!, headers: c.headers, ...(c.oauth ? { authProvider: oauthProvider(c.id) } : {}) };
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
    else if (c.oauth && !readAuth(c.id).tokens) out.push({ ...base, status: "sign-in", tools: [] }); // no point dialling a server that will answer 401
    else {
      try {
        const l = await connect(c);
        out.push({ ...base, status: "connected", tools: Object.keys(l.tools) });
      } catch (e) {
        out.push({ ...base, status: e instanceof UnauthorizedError ? "sign-in" : `error: ${(e as Error).message}`, tools: [] });
      }
    }
  }
  return out;
}
