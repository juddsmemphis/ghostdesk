"use client";

import { useEffect, useState } from "react";

type Step = { id: "hello" | "remember" | "app" | "job"; done: boolean };

const COPY: Record<Step["id"], { title: string; hint: string; button: string }> = {
  hello: { title: "Say hello", hint: "Ask it what it can do.", button: "Say hello" },
  remember: { title: "Teach it one thing", hint: "It keeps notes between chats, like how you like answers.", button: "Teach it" },
  app: { title: "Connect an app", hint: "Gmail, Google Drive, Notion and more. It asks before using them.", button: "Choose an app" },
  job: { title: "Give it a scheduled job", hint: "Something it does by itself, like a morning summary.", button: "Add a job" },
};

const HIDE_KEY = "ghostdesk.guide.hidden";

/** A checklist for a new bot: each step ticks itself when it is really done, and the card goes away once all four are. */
export function GettingStarted({ bot, refresh, busy, onSend, onProfile }: { bot: string; refresh: unknown; busy: boolean; onSend: (text: string) => void; onProfile: () => void }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [hidden, setHidden] = useState(true); // until localStorage is read, so it never flashes
  useEffect(() => setHidden(localStorage.getItem(`${HIDE_KEY}.${bot}`) === "1"), [bot]);
  useEffect(() => {
    const load = () => fetch(`/api/guide?bot=${bot}`).then((r) => r.json()).then((d) => setSteps(d.steps ?? null)).catch(() => {});
    load();
    const t = setInterval(load, 5000); // picks up steps done in the Profile panel, a file, or Telegram
    return () => clearInterval(t);
  }, [bot, refresh]);
  if (hidden || !steps || steps.every((s) => s.done)) return null;
  const act: Record<Step["id"], () => void> = {
    hello: () => onSend("Hi! What can you do for me?"),
    remember: () => onSend("Remember that I prefer short answers."),
    app: onProfile,
    job: onProfile,
  };
  return (
    <div className="rounded-card bg-surface p-5">
      <div className="flex items-center">
        <h2 className="text-[15px] font-semibold">Getting started</h2>
        <span className="ml-2 text-[12px] text-faint">{steps.filter((s) => s.done).length} of {steps.length} done</span>
        <button onClick={() => (localStorage.setItem(`${HIDE_KEY}.${bot}`, "1"), setHidden(true))} className="ml-auto text-[12px] text-faint hover:text-muted">
          Don't show again
        </button>
      </div>
      <ul className="mt-3 space-y-2">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-3">
            <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] ${s.done ? "bg-accent text-black" : "border border-rule text-transparent"}`}>
              ✓
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-[14px] ${s.done ? "text-faint line-through" : ""}`}>
                {COPY[s.id].title}
                {s.done && <span className="sr-only"> (done)</span>}
              </p>
              {!s.done && <p className="text-[12px] text-muted">{COPY[s.id].hint}</p>}
              {!s.done && (s.id === "app" || s.id === "job") && <p className="hidden text-[12px] text-faint desk:block">Find it under the Activity tab on the right.</p>}
            </div>
            {!s.done && (
              <button onClick={act[s.id]} disabled={busy && (s.id === "hello" || s.id === "remember")} className={`btn-ghost h-8 shrink-0 text-[13px] ${s.id === "app" || s.id === "job" ? "desk:hidden" : ""}`}>
                {COPY[s.id].button}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
