"use client";

import { useState } from "react";

export type ToolPart = {
  type: string;
  toolName?: string; // set on "dynamic-tool" parts, which is how tools from connected MCP servers arrive
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean; isAutomatic?: boolean };
};

const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

/** What the bot wants to do, in words a first-time user reads at a glance. */
export function describe(name: string, input: unknown): { verb: string; detail?: string } {
  const i = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case "run_bash":
      return { verb: "Run in its computer", detail: String(i.command ?? "") };
    case "browse_web": {
      const actions = (i.actions as { type: string; selector: string; value?: string }[] | undefined) ?? [];
      const n = actions.filter((a) => a.type !== "fill").length;
      const vault = actions.some((a) => /^vault:/.test(a.value ?? ""));
      const what = [vault && "fill in details from the Vault", n > 0 && (n === 1 ? "click or submit once" : `take ${n} actions`)].filter(Boolean).join(" and ");
      // Every step is listed so the user can see exactly what gets typed where before approving.
      const steps = actions.map((a) => `${a.type} ${a.selector}${a.value ? (a.value.startsWith("vault:") ? ` ← ${a.value}` : ` = "${a.value.slice(0, 60)}"`) : ""}`);
      return { verb: what ? `Open ${host(String(i.url))} and ${what}` : `Open ${host(String(i.url))}`, detail: steps.length ? `${String(i.url)}\n${steps.join("\n")}` : String(i.url) };
    }
    case "remember":
      return { verb: "Remember", detail: String(i.note ?? "") };
    case "web_search":
      return { verb: "Search the web", detail: String(i.query ?? "") };
    case "web_read":
      return { verb: "Read a web page", detail: String(i.url ?? "") };
    case "kb_search":
      return { verb: "Search its knowledge", detail: String(i.query ?? "") };
    case "kb_read":
      return { verb: "Read from its knowledge", detail: String(i.name ?? "") };
    case "kb_add":
      return { verb: "Keep in its knowledge, forever", detail: String(i.url ?? i.file ?? "") };
    case "kb_remove":
      return { verb: "Remove from its knowledge", detail: String(i.name ?? "") };
    case "share":
      return { verb: "Share with every bot", detail: String(i.note ?? "") };
    case "get_time":
      return { verb: "Check the time" };
    case "ask_bot":
      return { verb: `Ask ${String(i.bot ?? "another bot")}`, detail: String(i.message ?? "") };
    default:
      return { verb: `Use a connection: ${name.replace(/_/g, " ")}`, detail: Object.keys(i).length ? JSON.stringify(i) : undefined };
  }
}

export function ToolCard({ part, respond, bot }: { part: ToolPart; respond: (approvalId: string, approved: boolean) => void; bot: string }) {
  const [open, setOpen] = useState(false);
  const name = part.type === "dynamic-tool" ? (part.toolName ?? "tool") : part.type.replace(/^tool-/, "");
  const { verb, detail } = describe(name, part.input);
  const asking = part.state === "approval-requested" && !part.approval?.isAutomatic ? part.approval : undefined;
  const output = typeof part.output === "string" ? part.output : part.output === undefined ? "" : JSON.stringify(part.output, null, 2);
  const status =
    part.state === "output-denied" ? "Rejected" :
    part.state === "output-error" ? `Failed: ${part.errorText ?? ""}` :
    part.state === "output-available" ? "Done" :
    asking ? "Needs your approval" :
    part.state === "approval-responded" ? (part.approval?.approved ? "Approved" : "Rejected") : "Working…";

  return (
    <div className="max-w-xl rounded-2xl bg-surface px-4 py-3 text-[14px]">
      <div className="flex items-center gap-2">
        <span className="font-medium">{verb}</span>
        <span className={`ml-auto shrink-0 text-[12px] ${asking ? "rounded-full bg-[#222a10] px-2 py-0.5 font-medium text-accent" : part.state === "output-error" ? "text-negative" : "text-faint"}`}>{status}</span>
      </div>
      {detail && <p className={`mt-1 whitespace-pre-line break-words ${name === "run_bash" || name === "browse_web" ? "font-mono text-[13px]" : ""} text-muted`}>{detail}</p>}
      {asking && (
        <div className="mt-3 flex items-center gap-2">
          <button onClick={() => respond(asking.id, true)} className="btn-primary h-8">
            Approve
          </button>
          <button onClick={() => respond(asking.id, false)} className="btn-secondary h-8">
            Reject
          </button>
          <span className="text-[12px] text-faint">{bot} waits until you decide</span>
        </div>
      )}
      {output && (
        <div className="mt-2">
          <button onClick={() => setOpen((o) => !o)} className="text-[12px] text-faint hover:text-muted">
            {open ? "Hide result" : "Show result"}
          </button>
          {open && <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-ground p-3 font-mono text-[12px] text-muted">{output}</pre>}
        </div>
      )}
    </div>
  );
}
