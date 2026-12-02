import { tool } from "ai";
import { z } from "zod";
import { appendMemory } from "./brain";
import { exec } from "./computer";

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

/** Opening a page and typing into fields is free; clicking, pressing keys or submitting can post a form, so those ask. */
export const browseNeedsApproval = (i: z.infer<typeof browseInput>) => !!i.actions?.some((a) => a.type !== "fill");

/** Tools are built per bot, so memory and the container always belong to the bot that is running. */
export const makeTools = (bot: string) => ({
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
      const { code, output } = await exec(bot, ["node", "/opt/ghostdesk/browse.js", JSON.stringify(input)], 90_000);
      return code === 0 ? output : `Browser error: ${output}`;
    },
  }),
});

/** Pauses a call to a requiresApproval tool until the UI answers; a rejected call never executes. */
export const toolApproval = ({ toolCall }: { toolCall: { toolName: string; input: unknown } }) => {
  const gate = gates.get(toolCall.toolName) as Gate<unknown> | undefined;
  return gate && (typeof gate === "function" ? gate(toolCall.input) : gate) ? ("user-approval" as const) : undefined;
};
