"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Ghost, botName } from "./Ghost";
import { GettingStarted } from "./GettingStarted";
import { statusLine } from "./status";
import { SetupCard } from "./Settings";
import { ToolCard, WebSteps, webRuns, type ToolPart } from "./ToolCard";
import type { ComputerState } from "./Workspace";
import { mentions } from "@/server/mentions";

type Model = { id: string; label: string; name: string; tier: "free" | "paid" | "local"; effort: string[] };
const EFFORT_LABEL: Record<string, string> = { low: "Effort: low", medium: "Effort: medium", high: "Effort: high", on: "Thinking: on", off: "Thinking: off" };
const TIERS = [
  { tier: "free", title: "Free" },
  { tier: "paid", title: "Smarter, paid (uses your OpenRouter credit)" },
  { tier: "local", title: "On this computer" },
] as const;

type Props = { bot: string; bots: string[]; computer: ComputerState; onBack: () => void; onProfile: () => void };

const STARTERS = [
  { label: "Remember something", text: "Remember that I prefer short answers." },
  { label: "Look at a website", text: "Open https://news.ycombinator.com in your computer and tell me the top three stories." },
  { label: "Plan a scheduled job", text: "Help me plan a scheduled job that runs every weekday at 8:00 and lists what is in /workspace. Tell me what to put in it." },
];

export function Chat({ bot, bots, computer, onBack, onProfile }: Props) {
  const [models, setModels] = useState<Model[] | null>(null);
  const [apps, setApps] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState(""); // per bot: loaded from the server with the chat, saved with the next message
  const modelRef = useRef(model);
  modelRef.current = model;
  const effortRef = useRef(effort);
  const offered = models?.find((m) => m.id === model)?.effort ?? [];
  const shownEffort = offered.includes(effort) ? effort : ""; // a choice made for another model is not carried over
  effortRef.current = shownEffort;
  const [input, setInput] = useState("");
  const [attaching, setAttaching] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const { messages, setMessages, sendMessage, addToolApprovalResponse, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: `/api/chat?bot=${bot}`, body: () => ({ model: modelRef.current, effort: effortRef.current }) }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  const seen = useRef(0); // updatedAt of the saved chat we last showed
  const statusRef = useRef(status);
  statusRef.current = status;

  const loadModels = () =>
    fetch("/api/models").then((r) => r.json()).then((d: { models: Model[]; default: string }) => {
      setModels(d.models);
      const saved = localStorage.getItem("ghostdesk.model");
      setModel(d.models.find((m) => m.id === saved)?.id ?? d.models.find((m) => m.id === d.default)?.id ?? d.models[0]?.id ?? "");
    });

  useEffect(() => {
    fetch(`/api/chat?bot=${bot}`).then((r) => r.json()).then((d) => {
      seen.current = d.updatedAt;
      setMessages(d.messages);
      setEffort(d.effort ?? "");
    });
    loadModels();
    fetch(`/api/mcp?bot=${bot}&names=1`).then((r) => r.json()).then((d) => setApps(d.names ?? [])).catch(() => {});
  }, [bot, setMessages]);

  // Routine results and Telegram traffic land in the saved chat; pick them up while we are idle.
  useEffect(() => {
    const t = setInterval(async () => {
      if (statusRef.current !== "ready") return;
      const d = await (await fetch(`/api/chat?bot=${bot}`)).json();
      if (d.updatedAt > seen.current && statusRef.current === "ready") {
        seen.current = d.updatedAt;
        setMessages(d.messages);
      }
    }, 4000);
    return () => clearInterval(t);
  }, [bot, setMessages]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const busy = status === "submitted" || status === "streaming";
  const waiting = messages.at(-1)?.parts.some((p) => (p as unknown as ToolPart).state === "approval-requested" && !(p as unknown as ToolPart).approval?.isAutomatic);
  const canSend = !!model && !waiting;
  const [notice, setNotice] = useState("");
  const send = async (raw: string) => {
    if (!raw.trim() || busy || !canSend) return;
    // `@scout @ledger text` goes to those bots; their replies show in their own chats (and light up the rail).
    const { targets, text } = mentions(raw, bots);
    const others = targets.filter((t) => t !== bot);
    if (others.length && !text) return setNotice("Add a message after the @name.");
    setInput("");
    setNotice("");
    if (targets.length === 0 || targets.includes(bot)) sendMessage({ text });
    if (others.length === 0) return;
    const names = others.map(botName).join(", ");
    setNotice(`Sent to ${names}. Waiting for a reply…`);
    const failures = (
      await Promise.all(
        others.map(async (o) => {
          const res = await fetch(`/api/ask?bot=${o}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
          if (res?.ok) return null;
          return `${botName(o)}: ${res ? ((await res.json()) as { error?: string }).error ?? res.status : "no response"}`;
        }),
      )
    ).filter(Boolean);
    setNotice(failures.length ? failures.join(" · ") : `${names} replied. Open their chat to read it.`);
  };

  const attach = async (f: File) => {
    setAttaching(true);
    const body = new FormData();
    body.append("file", f);
    const res = await fetch(`/api/files?bot=${bot}`, { method: "POST", body });
    setAttaching(false);
    if (!res.ok) return;
    const { path } = await res.json();
    send(`I put a file in your workspace: /workspace/${path}. Take a look.`);
  };

  const last = (messages.at(-1)?.parts ?? []) as unknown as ToolPart[];
  const approvals = last.filter((p) => p.state === "approval-requested" && !p.approval?.isAutomatic).length;
  const needsCode = last.some((p) => p.type === "tool-ask_secret" && p.state === "input-available");
  const { text: subtitle, needsYou: needs } = statusLine({ approvals, needsCode, busy, computer });

  // The model and thinking menus and Clear: in the header from tablet width up, in a bar under it on a phone.
  const controls = (
    <>
        <select
          value={model}
          onChange={(e) => (setModel(e.target.value), localStorage.setItem("ghostdesk.model", e.target.value))}
          className="h-9 min-w-0 flex-1 truncate rounded-full bg-surface px-3 sm:ml-auto sm:max-w-[45%] sm:flex-none text-[13px] text-muted outline-none hover:text-ink focus:ring-2 focus:ring-control"
          aria-label="Model"
        >
          {models?.length === 0 && <option value="">No model yet</option>}
          {TIERS.map(({ tier, title }) => {
            const group = models?.filter((m) => m.tier === tier) ?? [];
            return group.length > 0 && (
              <optgroup key={tier} label={title}>
                {group.map((m) => (
                  <option key={m.id} value={m.id} title={m.label}>
                    {m.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        {offered.length > 0 && (
          <select
            value={shownEffort}
            onChange={(e) => setEffort(e.target.value)}
            className="h-9 shrink-0 rounded-full bg-surface px-3 text-[13px] text-muted outline-none hover:text-ink focus:ring-2 focus:ring-control"
            aria-label="Effort"
            title="How hard it thinks before answering. More effort is slower and uses more credit."
          >
            <option value="">Thinking: default</option>
            {offered.map((o) => (
              <option key={o} value={o}>
                {EFFORT_LABEL[o]}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={() => fetch(`/api/chat?bot=${bot}`, { method: "DELETE" }).then(() => setMessages([]))}
          className="btn-ghost shrink-0"
          title="Clear this chat"
        >
          Clear
        </button>
    </>
  );

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-rule px-4 md:px-6">
        <button onClick={onBack} className="btn-ghost -ml-2 md:hidden" aria-label="All bots">
          Bots
        </button>
        <Ghost id={bot} size={30} awake={computer === "awake"} />
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold leading-tight">{botName(bot)}</h1>
          <p className={`text-[12px] leading-tight ${needs ? "text-accent" : "text-faint"}`}>{subtitle}</p>
        </div>
        <div className="hidden sm:contents">{controls}</div>
        <button onClick={onProfile} className="btn-ghost desk:hidden" aria-label="Open profile">
          Profile
        </button>
      </header>
      <div className="flex shrink-0 items-center gap-2 border-b border-rule px-4 py-2 sm:hidden">{controls}</div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6">
        <div className="mx-auto max-w-3xl space-y-5">
          {models && models.length === 0 && <SetupCard onDone={() => loadModels()} />}
          {models && models.length > 0 && <GettingStarted bot={bot} refresh={busy} busy={busy || !!waiting} onSend={send} onProfile={onProfile} />}
          {messages.length === 0 && models && models.length > 0 && (
            <div className="py-10 text-center">
              <Ghost id={bot} size={64} awake={computer === "awake"} className="mx-auto" />
              <p className="mt-4 text-[15px]">
                {botName(bot)} is listening.
              </p>
              <p className="mt-1 text-[13px] text-muted">Talk to it like a colleague. It asks before it does anything risky.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {[...STARTERS, ...(apps.some((a) => /gmail|outlook|mail/i.test(a)) ? [{ label: "Check my email", text: "Look at my latest emails and tell me which ones need a reply." }] : []), ...(apps.some((a) => /google drive|onedrive|sharepoint/i.test(a)) ? [{ label: "Find a document", text: "Search my connected documents and list the most recent ones." }] : [])].map((s) => (
                  <button key={s.label} onClick={() => send(s.text)} className="chip bg-surface text-ink hover:bg-raised">
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => {
            const runs = webRuns(m.parts as unknown as ToolPart[]); // back-to-back web look-ups fold into one line
            const card = (p: ToolPart) => <ToolCard key={p.toolCallId} part={p} bot={botName(bot)} botId={bot} respond={(id, approved) => addToolApprovalResponse({ id, approved })} />;
            return (
            <div key={m.id} className={m.role === "user" ? "ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-raised px-4 py-2.5" : "max-w-[85%] space-y-3"}>
              {m.parts.map((p, i) =>
                runs.starts.has(i) ? (
                  <WebSteps key={i} parts={runs.starts.get(i)!} card={card} />
                ) : runs.covered.has(i) ? null : p.type === "text" ? (
                  m.role === "user" ? (
                    <p key={i} className="whitespace-pre-wrap text-[14px] leading-relaxed">
                      {p.text}
                    </p>
                  ) : (
                    <div key={i} className="md text-[15px]">
                      <Markdown>{p.text}</Markdown>
                    </div>
                  )
                ) : p.type.startsWith("tool-") || p.type === "dynamic-tool" ? (
                  <ToolCard key={i} part={p as unknown as ToolPart} bot={botName(bot)} botId={bot} respond={(id, approved) => addToolApprovalResponse({ id, approved })} />
                ) : null,
              )}
            </div>
            );
          })}
          {busy && messages.at(-1)?.role === "user" && <p className="text-[13px] text-faint">{botName(bot)} is thinking…</p>}
          {error && <p className="text-[13px] text-negative">{error.message}</p>}
          <div ref={end} />
        </div>
      </div>

      <form
        className="shrink-0 px-4 pb-4 pt-2 md:px-6"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        {notice && <p className="mx-auto max-w-3xl px-4 pb-1.5 text-[12px] text-faint">{notice}</p>}
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-full bg-surface py-1.5 pl-2 pr-1.5 focus-within:ring-2 focus-within:ring-control">
          <input ref={file} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && attach(e.target.files[0])} />
          <button type="button" onClick={() => file.current?.click()} disabled={attaching || !canSend} className="btn-ghost h-9 w-9 px-0 text-[20px] leading-none" aria-label="Attach a file" title="Put a file in the bot's workspace">
            +
          </button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={waiting ? "Waiting for your decision above…" : !model ? "Add a model to start" : bots.length > 1 ? `Message ${botName(bot)}, or @name another bot` : `Message ${botName(bot)}`}
            disabled={!canSend}
            className="h-9 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint disabled:opacity-60"
          />
          {busy ? (
            <button type="button" onClick={stop} className="btn-secondary h-9">
              Stop
            </button>
          ) : (
            <button disabled={!canSend || !input.trim()} className="btn-primary h-9">
              Send
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
