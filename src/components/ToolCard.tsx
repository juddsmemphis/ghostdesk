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
      const code = actions.some((a) => /^secret:/.test(a.value ?? ""));
      const what = [vault && "fill in details from the Vault", code && "type the code you entered", n > 0 && (n === 1 ? "click or submit once" : `take ${n} actions`)].filter(Boolean).join(" and ");
      // Every step is listed so the user can see exactly what gets typed where before approving.
      const steps = actions.map((a) => `${a.type} ${a.selector}${a.value ? (a.value.startsWith("vault:") ? ` ← ${a.value}` : a.value.startsWith("secret:") ? " ← the code you entered" : ` = "${a.value.slice(0, 60)}"`) : ""}`);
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
    case "ask_secret":
      return { verb: "Needs a code from you", detail: String(i.label ?? "") };
    case "ask_bot":
      return { verb: `Ask ${String(i.bot ?? "another bot")}`, detail: String(i.message ?? "") };
    default:
      return { verb: `Use a connection: ${name.replace(/_/g, " ")}`, detail: Object.keys(i).length ? JSON.stringify(i) : undefined };
  }
}

const isWeb = (p: ToolPart) => p.type === "tool-web_search" || p.type === "tool-web_read";

/** Step markers and the model's reasoning sit between look-ups made in different steps and show nothing, so they do not break a run. */
const invisible = (p: ToolPart) => p.type === "step-start" || p.type === "reasoning";

/** Runs of two or more web look-ups in one reply with nothing visible between them: the look-ups of each run, where it starts, and every index it covers. */
export function webRuns(parts: ToolPart[]) {
  const starts = new Map<number, ToolPart[]>();
  const covered = new Set<number>();
  for (let i = 0; i < parts.length; i++) {
    if (!isWeb(parts[i])) continue;
    let last = i;
    for (let k = i + 1; k < parts.length && (isWeb(parts[k]) || invisible(parts[k])); k++) if (isWeb(parts[k])) last = k;
    const run = parts.slice(i, last + 1).filter(isWeb);
    if (run.length > 1) {
      starts.set(i, run);
      for (let k = i; k <= last; k++) covered.add(k);
    }
    i = last;
  }
  return { starts, covered };
}

/** A run of web look-ups folded into one line; every step stays one click away. */
export function WebSteps({ parts, card }: { parts: ToolPart[]; card: (p: ToolPart) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const searches = parts.filter((p) => p.type === "tool-web_search").length;
  const pages = parts.length - searches;
  const running = parts.some((p) => p.state !== "output-available" && p.state !== "output-error");
  const failed = parts.filter((p) => p.state === "output-error").length;
  const what = [searches > 0 && `${searches} search${searches > 1 ? "es" : ""}`, pages > 0 && `read ${pages} page${pages > 1 ? "s" : ""}`].filter(Boolean).join(", ");
  return (
    <div className="max-w-xl rounded-2xl bg-surface px-4 py-3 text-[14px]">
      <div className="flex items-center gap-2">
        <span className="font-medium">Looked it up on the web</span>
        <span className={`ml-auto shrink-0 text-[12px] ${failed ? "text-negative" : "text-faint"}`}>{running ? "Working…" : failed ? `${what} · ${failed} failed` : what}</span>
      </div>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1 text-[12px] text-faint hover:text-muted">
        {open ? "Hide steps" : "Show steps"}
      </button>
      {open && <div className="mt-2 space-y-2">{parts.map((p) => card(p))}</div>}
    </div>
  );
}

export function ToolCard({ part, respond, bot, botId }: { part: ToolPart; respond: (approvalId: string, approved: boolean) => void; bot: string; botId: string }) {
  const [open, setOpen] = useState(false);
  const name = part.type === "dynamic-tool" ? (part.toolName ?? "tool") : part.type.replace(/^tool-/, "");
  const { verb, detail } = describe(name, part.input);
  const waitingForCode = name === "ask_secret" && (part.state === "input-available" || part.state === "input-streaming");
  const asking = part.state === "approval-requested" && !part.approval?.isAutomatic ? part.approval : undefined;
  const output = typeof part.output === "string" ? part.output : part.output === undefined ? "" : JSON.stringify(part.output, null, 2);
  const status =
    part.state === "output-denied" ? "Rejected" :
    part.state === "output-error" ? `Failed: ${part.errorText ?? ""}` :
    part.state === "output-available" ? "Done" :
    waitingForCode ? "Waiting for you" :
    asking ? "Needs your approval" :
    part.state === "approval-responded" ? (part.approval?.approved ? "Approved" : "Rejected") : "Working…";

  return (
    <div className="max-w-xl rounded-2xl bg-surface px-4 py-3 text-[14px]">
      <div className="flex items-center gap-2">
        <span className="font-medium">{verb}</span>
        <span className={`ml-auto shrink-0 text-[12px] ${asking ? "rounded-full bg-[#222a10] px-2 py-0.5 font-medium text-accent" : part.state === "output-error" ? "text-negative" : "text-faint"}`}>{status}</span>
      </div>
      {detail && <p className={`mt-1 whitespace-pre-line break-words ${name === "run_bash" || name === "browse_web" ? "font-mono text-[13px]" : ""} text-muted`}>{detail}</p>}
      {waitingForCode && part.state === "input-available" && <SecretBox bot={botId} botName={bot} toolCallId={part.toolCallId} site={String((part.input as { site?: string } | undefined)?.site ?? "")} />}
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

/** A private box for a one-time code. It goes straight to the server's memory, not through the chat, so the bot never sees it. */
function SecretBox({ bot, botName, toolCallId, site }: { bot: string; botName: string; toolCallId: string; site: string }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "declined">("idle");
  const [err, setErr] = useState("");
  const post = async (body: { value?: string; decline?: boolean }) => {
    setState("sending"), setErr("");
    try {
      const res = await fetch(`/api/secret?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ toolCallId, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return (setState("idle"), setErr(data.error ?? "Could not send"));
      setValue("");
      setState(body.decline ? "declined" : "sent");
    } catch {
      setState("idle"), setErr("Could not reach the app. Try again.");
    }
  };
  if (state === "sent" || state === "declined") return <p className="mt-2 text-[13px] text-muted">{state === "sent" ? "Sent. It is forgotten once the step that types it finishes, or after a few minutes." : "Not sent."}</p>;
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) post({ value });
      }}
    >
      <input type="password" value={value} onChange={(e) => setValue(e.target.value)} autoFocus autoComplete="one-time-code" aria-label="Code" placeholder="Type the code here" className="field" />
      <p className="text-[12px] text-faint">{site ? `Only for ${site}. ` : "Not tied to one site. "}{botName} cannot see what you type here. It is kept in memory only, typed in for one browser step (a failed step can retry), and gone after a few minutes.</p>
      {err && <p className="text-[13px] text-negative">{err}</p>}
      <div className="flex gap-2">
        <button disabled={!value.trim() || state === "sending"} className="btn-primary h-8">
          Send privately
        </button>
        <button type="button" onClick={() => post({ decline: true })} className="btn-secondary h-8">
          I can&apos;t do this
        </button>
      </div>
    </form>
  );
}
