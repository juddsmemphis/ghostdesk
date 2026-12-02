import { tool } from "ai";
import { z } from "zod";
import { ask } from "./ask";
import { appendMemory, appendTeam, botExists, listBots } from "./brain";
import { exec } from "./computer";
import { resolveVaultRefs, scrubValues, usesVault } from "./vault";

type Gate<I> = boolean | ((input: I) => boolean);
const gates = new Map<string, Gate<never>>();

/**
 * Define a tool. `requiresApproval` (true, or a function of the input for per-call decisions) is enforced
 * centrally by `toolApproval` below, so a tool author can't forget the gate: the body never runs until the UI approves.
 */
function define<I>(
  name: string,
  d: { description: string; inputSchema: z.ZodType<I>; requiresApproval?: Gate<I>; execute: (input: I) => Promise<string> },
) {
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
export const browseNeedsApproval = (i: z.infer<typeof browseInput>) => !!i.actions?.some((a) => a.type !== "fill") || usesVault(i.actions);

/** A bot may ask another bot, which may ask a third; after that the chain stops so two bots cannot loop forever. */
export const MAX_ASK_DEPTH = 2;
/** And within one run, at most this many asks, so a single turn cannot fan out across the whole desk. */
export const MAX_ASKS_PER_RUN = 3;

/** Tools are built per bot (and per run), so memory and the container always belong to the bot that is running. */
export const makeTools = (bot: string, askDepth = 0, asks = { n: 0 }) => ({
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
      return "Saved to MEMORY.md";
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
      try {
        if (actions && usesVault(actions)) {
          // The fill-time site check lives in browse.js; a computer built from an older image would skip it, so refuse.
          const probe = await exec(bot, ["grep", "-c", "a.site", "/opt/ghostdesk/browse.js"]);
          if (probe.code !== 0) return "Vault: this bot computer was built from an older image. Put it to sleep and wake it up again to rebuild, then retry.";
          ({ actions, values } = resolveVaultRefs(input.url, actions)); // real values go to the browser only, never into the model's context
        }
      } catch (e) {
        return `Vault: ${(e as Error).message}`;
      }
      const { code, output } = await exec(bot, ["node", "/opt/ghostdesk/browse.js", JSON.stringify({ ...input, actions })], 90_000);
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
  const gate = gates.get(toolCall.toolName) as Gate<unknown> | undefined;
  return gate && (typeof gate === "function" ? gate(toolCall.input) : gate) ? ("user-approval" as const) : undefined;
};
