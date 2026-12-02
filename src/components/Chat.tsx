"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { useEffect, useRef, useState } from "react";
import { BotSwitcher } from "./BotSwitcher";
import { ToolCard, type ToolPart } from "./ToolCard";

type Model = { id: string; label: string };

type Props = { bot: string; bots: string[]; onBot: (id: string) => void; onCreate: (id: string) => Promise<string | undefined> };

export function Chat({ bot, bots, onBot, onCreate }: Props) {
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState("");
  const modelRef = useRef(model);
  modelRef.current = model;
  const [input, setInput] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const { messages, setMessages, sendMessage, addToolApprovalResponse, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: `/api/chat?bot=${bot}`, body: () => ({ model: modelRef.current }) }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  const seen = useRef(0); // updatedAt of the saved chat we last showed
  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => {
    fetch(`/api/chat?bot=${bot}`).then((r) => r.json()).then((d) => {
      seen.current = d.updatedAt;
      setMessages(d.messages);
    });
    fetch("/api/models").then((r) => r.json()).then((d: { models: Model[] }) => {
      setModels(d.models);
      const saved = localStorage.getItem("ghostdesk.model");
      setModel(d.models.find((m) => m.id === saved)?.id ?? d.models[0]?.id ?? "");
    });
  }, [bot, setMessages]);

  // Routine results and Telegram approvals land in the saved chat; pick them up while we are idle.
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
  const waiting = messages.at(-1)?.parts.some((p) => (p as unknown as ToolPart).state === "approval-requested");

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
        <h1 className="font-semibold tracking-tight">GhostDesk</h1>
        <BotSwitcher bot={bot} bots={bots} onBot={onBot} onCreate={onCreate} />
        <select
          value={model}
          onChange={(e) => (setModel(e.target.value), localStorage.setItem("ghostdesk.model", e.target.value))}
          className="ml-auto max-w-[40%] rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm"
          aria-label="Model"
        >
          {models.length === 0 && <option value="">No models: set OPENROUTER_API_KEY or start Ollama</option>}
          {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <button
          onClick={() => fetch(`/api/chat?bot=${bot}`, { method: "DELETE" }).then(() => setMessages([]))}
          className="text-sm text-zinc-400 hover:text-zinc-100"
        >
          Clear
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && <p className="text-sm text-zinc-500">Say something. Try: &ldquo;Remember that I prefer short answers.&rdquo;</p>}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "ml-auto max-w-[85%] rounded-lg bg-indigo-600/30 px-3 py-2" : "max-w-[85%] space-y-2"}>
            {m.parts.map((p, i) =>
              p.type === "text" ? (
                <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed">{p.text}</p>
              ) : p.type.startsWith("tool-") ? (
                <ToolCard key={i} part={p as unknown as ToolPart} respond={(id, approved) => addToolApprovalResponse({ id, approved })} />
              ) : null,
            )}
          </div>
        ))}
        {error && <p className="text-sm text-red-400">{error.message}</p>}
        <div ref={end} />
      </div>

      <form
        className="flex gap-2 border-t border-zinc-800 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim() || busy || waiting || !model) return;
          sendMessage({ text: input });
          setInput("");
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={waiting ? "Waiting for your approval above…" : "Message"}
          disabled={waiting}
          className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50"
        />
        {busy ? (
          <button type="button" onClick={stop} className="rounded-md bg-zinc-700 px-4 text-sm">Stop</button>
        ) : (
          <button disabled={!model || waiting} className="rounded-md bg-indigo-600 px-4 text-sm disabled:opacity-40">Send</button>
        )}
      </form>
    </section>
  );
}
