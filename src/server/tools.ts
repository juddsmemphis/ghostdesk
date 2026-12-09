import fs from "node:fs";
import path from "node:path";
import { tool } from "ai";
import { z } from "zod";
import { ask } from "./ask";
import { appendMemory, appendTeam, botExists, listBots } from "./brain";
import { exec } from "./computer";
import { addKnowledgeFromWorkspace, addKnowledgeUrl, archiveMemory, READ_MAX, readKnowledge, removeKnowledge, searchKnowledge } from "./knowledge";
import { requestSecret, resolveSecretRefs, settleSecrets, usesSecret } from "./secrets";
import { normaliseSite, resolveVaultRefs, scrubValues, usesVault } from "./vault";
import { webRead, webSearch } from "./web";

type Gate<I> = boolean | ((input: I) => boolean);
const gates = new Map<string, Gate<never>>();
/** Every tool defined here. Anything else the model can call comes from a connected MCP server and always asks. */
export const BUILTIN_TOOL_NAMES = new Set(["get_time", "remember", "share", "kb_search", "kb_read", "kb_add", "kb_remove", "web_search", "web_read", "run_bash", "browse_web", "ask_bot", "ask_secret"]);
const builtin = BUILTIN_TOOL_NAMES;

/**
 * Define a tool. `requiresApproval` (true, or a function of the input for per-call decisions) is enforced
 * centrally by `toolApproval` below, so a tool author can't forget the gate: the body never runs until the UI approves.
 */
function define<I>(
  name: string,
  d: { description: string; inputSchema: z.ZodType<I>; requiresApproval?: Gate<I>; execute: (input: I, ctx: { toolCallId: string; abortSignal?: AbortSignal }) => Promise<string> },
) {
  builtin.add(name);
  if (d.requiresApproval) gates.set(name, d.requiresApproval as Gate<never>);
  return tool({ description: d.description, inputSchema: d.inputSchema, execute: d.execute });
}

// Commands that only read. Anything else, or any shell syntax that could chain/redirect/expand, asks first.
const READ_ONLY = new Set(["ls", "cat", "pwd", "echo", "head", "tail", "wc", "grep", "date", "whoami", "uname", "df", "du", "file", "stat", "which", "ps", "uniq"]);

/** Fail closed: true unless every pipe segment is a plain read-only command. */
export function bashNeedsApproval(command: string): boolean {
  if (/[;&<>`$(){}\n\\]/.test(command)) return true;
  return command.split("|").some((seg) => !READ_ONLY.has(seg.trim().split(/\s+/)[0]));
}

const action = z.object({
  type: z.enum(["fill", "click", "press", "submit"]),
  selector: z.string().describe("CSS selector"),
  value: z.string().optional(),
});
const browseInput = z.object({
  url: z.string().url().refine((u) => /^https?:/.test(u), "http(s) only"),
  actions: z.array(action).max(20).optional(),
});

/** Opening a page and typing into fields is free; clicking, pressing keys, submitting, or filling anything from the Vault asks. */
/** The in-container browser script, read from the repo so every bot computer runs the current version. */
const browseScript = () => fs.readFileSync(path.join(process.cwd(), "docker/bot-computer/browse.js"), "utf8");

export const browseNeedsApproval = (i: z.infer<typeof browseInput>) => !!i.actions?.some((a) => a.type !== "fill") || usesVault(i.actions) || usesSecret(i.actions);

/** A bot may ask another bot, which may ask a third; after that the chain stops so two bots cannot loop forever. */
export const MAX_ASK_DEPTH = 2;
/** And within one run, at most this many asks, so a single turn cannot fan out across the whole desk. */
export const MAX_ASKS_PER_RUN = 3;
/** Web searches allowed in one reply: models tend to keep searching; after this they are told to read a page or answer. */
export const MAX_SEARCHES_PER_RUN = 2;

/** Tools are built per bot (and per run), so memory and the container always belong to the bot that is running. */
/** `watched`: a person is in the desk chat right now, so a bot may ask them to type a one-time code (ask_secret). Routines and Telegram runs have nobody to ask. */
export const makeTools = (bot: string, askDepth = 0, asks = { n: 0 }, watched = false, searched = { n: 0 }) => ({
  ...(watched && {
    ask_secret: define("ask_secret", {
      description:
        "Ask the user to type a one-time code or other secret you must not see: a texted or emailed verification code, a 2FA or authenticator code, a PIN. Never ask for these in the chat. They type it into a private box; you get a handle like secret:<id>, good for one successful step (a failed step can retry), and you use it as the value of a `fill` action in browse_web (the real code is typed in for you). Say what it is for in `label`; give `site` (for example github.com) so it can only be typed there.",
      inputSchema: z.object({ label: z.string().min(1).max(120).describe("What the user is asked for, e.g. 'the 6-digit code texted to your phone'"), site: z.string().max(100).optional() }),
      execute: async (input, ctx) => {
        const site = input.site ? normaliseSite(input.site) : undefined;
        const id = await requestSecret(bot, ctx.toolCallId, { label: input.label, site }, { signal: ctx.abortSignal });
        return id ? `The user entered it. Use secret:${id} as the value of a fill action in browse_web. Once a step with it completes, it is used up; if the step fails you can retry with the same handle (up to 3 tries). It expires in about 10 minutes.` : "The user did not provide it (declined or no answer). Do not ask again unless they tell you to.";
      },
    }),
  }),
  get_time: define("get_time", {
    description: "Get the current date and time on this machine.",
    inputSchema: z.object({}),
    execute: async () => new Date().toString(),
  }),
  remember: define("remember", {
    description: "Save a durable note to the bot's MEMORY.md file.",
    inputSchema: z.object({ note: z.string().min(1).max(500) }),
    requiresApproval: true,
    execute: async ({ note }) => {
      appendMemory(bot, note);
      const archived = await archiveMemory(bot).catch((e) => (console.error(`[memory] archive: ${(e as Error).message}`), null));
      return archived ? `Saved to MEMORY.md; its oldest notes moved to Knowledge as ${archived}` : "Saved to MEMORY.md";
    },
  }),
  share: define("share", {
    description: "Save a note to TEAM.md, the notes file every bot on this desk reads. Use it for facts other bots need.",
    inputSchema: z.object({ note: z.string().min(1).max(500) }),
    requiresApproval: true,
    execute: async ({ note }) => {
      appendTeam(bot, note);
      return "Saved to TEAM.md";
    },
  }),
  kb_search: define("kb_search", {
    description: "Search this bot's Knowledge (documents kept for it, word for word) and get the exact passages that match. Quote them; do not paraphrase from memory.",
    inputSchema: z.object({ query: z.string().min(1).max(200) }),
    execute: async ({ query }) => {
      const hits = await searchKnowledge(bot, query);
      return hits.length ? hits.map((h) => `[${h.name} #${h.idx}${h.how === "meaning" ? ", related by meaning" : ""}]\n${h.text}`).join("\n\n---\n\n") : "Nothing in Knowledge matches that. Try other words, or kb_read a file by name.";
    },
  }),
  kb_read: define("kb_read", {
    description: "Read an exact slice of one Knowledge file by name (character range, 8000 at a time).",
    inputSchema: z.object({ name: z.string().min(1), from: z.number().int().min(0).optional(), to: z.number().int().min(1).optional() }),
    execute: async ({ name, from = 0, to }) => readKnowledge(bot, name, from, Math.min(to ?? from + READ_MAX, from + READ_MAX)),
  }),
  kb_add: define("kb_add", {
    description: "Keep something in this bot's Knowledge forever: a web page by url, or a file from /workspace by path. Asks the user first.",
    inputSchema: z.object({ url: z.string().url().optional(), file: z.string().optional() }).refine((i) => !!i.url !== !!i.file, "give url or file"),
    requiresApproval: true,
    execute: async ({ url, file }) => {
      const item = url ? await addKnowledgeUrl(bot, url) : await addKnowledgeFromWorkspace(bot, file!);
      return `Kept "${item.name}" in Knowledge (${item.chunks} passage${item.chunks === 1 ? "" : "s"})`;
    },
  }),
  kb_remove: define("kb_remove", {
    description: "Remove one file from this bot's Knowledge. Only when the user asks. Asks the user first.",
    inputSchema: z.object({ name: z.string().min(1) }),
    requiresApproval: true,
    execute: async ({ name }) => {
      removeKnowledge(bot, name);
      return `Removed "${name}" from Knowledge`;
    },
  }),
  web_search: define("web_search", {
    description: "Search the web (DuckDuckGo). Use it for anything recent, changing, or outside what you know for certain. Returns titles, links and snippets; follow up with web_read.",
    inputSchema: z.object({ query: z.string().min(1).max(200) }),
    execute: async ({ query }) => {
      if (++searched.n > MAX_SEARCHES_PER_RUN) return `Search limit reached for this reply (${MAX_SEARCHES_PER_RUN}). Do not search again: read one of the pages you already found with web_read, or answer from what you have and say what is still uncertain.`;
      const hits = await webSearch(query);
      return hits.length ? hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`).join("\n") : "No results.";
    },
  }),
  web_read: define("web_read", {
    description: "Read a public web page as text (no login, no clicks). For pages that need a login or a click, use browse_web.",
    inputSchema: z.object({ url: z.string().url() }),
    execute: async ({ url }) => webRead(url),
  }),
  run_bash: define("run_bash", {
    description: "Run a bash command in the bot's sandboxed Linux computer (working dir /workspace, which is shared with the host). Python 3 and Node are installed.",
    inputSchema: z.object({ command: z.string().min(1).max(4000) }),
    requiresApproval: ({ command }) => bashNeedsApproval(command),
    execute: async ({ command }) => {
      const { code, output } = await exec(bot, ["bash", "-c", command]);
      return `exit ${code}\n${output}`;
    },
  }),
  browse_web: define("browse_web", {
    description:
      "Use the bot computer's Chromium (the user can watch it and log in by hand; the session persists). Opens `url`, runs optional actions in order, and returns the final page URL, title and text.",
    inputSchema: browseInput,
    requiresApproval: browseNeedsApproval,
    execute: async (input) => {
      let actions = input.actions;
      let values: string[] = [];
      let usedSecrets: string[] = [];
      try {
        if (actions && usesVault(actions)) {
          ({ actions, values } = resolveVaultRefs(bot, input.url, actions)); // real values go to the browser only, never into the model's context
        }
        if (actions && usesSecret(actions)) {
          const s = resolveSecretRefs(bot, input.url, actions);
          actions = s.actions;
          values = [...values, ...s.values];
          usedSecrets = s.used;
        }
      } catch (e) {
        return `Vault: ${(e as Error).message}`;
      }
      // Everything from here runs inside try/finally so a resolved code is always settled.
      // The request goes in on standard input: a command line is visible to every process in the container (ps, /proc), and
      // Vault values are in it. The script itself is sent from here, so a computer built from an older image still runs the current one
      // (the image sets NODE_PATH for the global playwright).
      let code = 1;
      let output = "";
      try {
        const payload = JSON.stringify({ ...input, actions });
        ({ code, output } = await exec(bot, ["node", "-e", browseScript()], 90_000, payload));
      } finally {
        settleSecrets(usedSecrets, code === 0); // a typed code is used up only when the step completed
      }
      const safe = scrubValues(output, values);
      return code === 0 ? safe : `Browser error: ${safe}`;
    },
  }),
  ...(askDepth < MAX_ASK_DEPTH && {
    ask_bot: define("ask_bot", {
      description: `Send a message to another bot on this desk and wait for its reply. The other bot sees it in its own chat and answers with its own memory and tools. Bots: ${listBots().join(", ")}.`,
      inputSchema: z.object({ bot: z.string().describe("the other bot's id"), message: z.string().min(1).max(4000) }),
      requiresApproval: true, // a human starts every bot-to-bot conversation; @mentions from the composer are already the human
      execute: async ({ bot: target, message }) => {
        if (++asks.n > MAX_ASKS_PER_RUN) return `Ask limit reached for this run (${MAX_ASKS_PER_RUN}). Answer with what you have.`;
        if (target === bot) return "That is you. Ask a different bot.";
        if (!botExists(target)) return `No bot "${target}". Bots: ${listBots().join(", ")}`;
        return ask(target, `From ${bot}: ${message}`, undefined, askDepth + 1);
      },
    }),
  }),
});

/** Pauses a call to a requiresApproval tool until the UI answers; a rejected call never executes. */
export const toolApproval = ({ toolCall }: { toolCall: { toolName: string; input: unknown } }) => {
  if (!builtin.has(toolCall.toolName)) return "user-approval" as const; // a tool from a connected MCP server: always ask
  const gate = gates.get(toolCall.toolName) as Gate<unknown> | undefined;
  return gate && (typeof gate === "function" ? gate(toolCall.input) : gate) ? ("user-approval" as const) : undefined;
};
