"use client";

import { useEffect, useState } from "react";
import { useEscape } from "./useEscape";

export type SettingsInfo = { openrouter: boolean; openrouterFromEnv: boolean; telegram: boolean; digestTime: string; digestFromEnv: boolean };

export const fetchSettings = async (): Promise<SettingsInfo> => (await fetch("/api/settings")).json();

/** Paste an OpenRouter key. Stored locally in the SQLite settings table; the UI never shows it again. */
export function KeyForm({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ openrouterKey: key }) });
        setBusy(false);
        if (!res.ok) return setErr((await res.json()).error);
        setKey("");
        setErr("");
        onSaved();
      }}
    >
      <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-or-v1-…" autoComplete="off" className="field flex-1" aria-label="OpenRouter key" />
      <button disabled={!key.trim() || busy} className="btn-primary">
        {busy ? "Saving…" : "Save key"}
      </button>
      {err && <p className="text-[13px] text-negative sm:self-center">{err}</p>}
    </form>
  );
}

/** Shown in the chat when no model is available: the one thing a new user has to do. */
export function SetupCard({ onDone }: { onDone: () => void }) {
  return (
    <div className="mx-auto max-w-lg rounded-card bg-surface p-6">
      <h2 className="text-[20px] font-semibold">Give your ghost a brain</h2>
      <p className="mt-1 text-[14px] text-muted">
        GhostDesk needs a model to think with. It is free to start: a free{" "}
        <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          OpenRouter key
        </a>{" "}
        unlocks free models, and the same key lets you switch to smarter paid ones later. Paste it here; it stays on this machine.
      </p>
      <div className="mt-4">
        <KeyForm onSaved={onDone} />
      </div>
      <p className="mt-4 text-[13px] text-faint">
        Prefer local models? Start{" "}
        <a href="https://ollama.com" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Ollama
        </a>{" "}
        and its models appear in the model menu by themselves.
      </p>
    </div>
  );
}

export function SettingsDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  useEscape(onClose);
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  const load = () => fetchSettings().then(setInfo);
  useEffect(() => void load(), []);
  const clear = async () => {
    await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ openrouterKey: "" }) });
    load();
    onChanged();
  };
  const [sending, setSending] = useState(false);
  const [digestMsg, setDigestMsg] = useState("");
  const post = (body: object) => fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const saveDigest = async (digestTime: string) => {
    const res = await post({ digestTime });
    setDigestMsg(res.ok ? (digestTime ? `Daily at ${digestTime}.` : "Off.") : (await res.json()).error);
    load();
  };
  const sendNow = async () => {
    setSending(true);
    const res = await post({ sendDigest: true });
    setSending(false);
    setDigestMsg(res.ok ? "Sent to your Telegram." : (await res.json()).error);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-card bg-surface p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-[20px] font-semibold">Settings</h2>

        <section className="mt-5">
          <h3 className="text-[14px] font-medium">OpenRouter key</h3>
          <p className="mt-0.5 text-[13px] text-muted">
            {!info ? "…" : info.openrouterFromEnv ? "Set in .env on this machine." : info.openrouter ? "Saved on this machine." : "Not set. Models from OpenRouter will not appear."}
          </p>
          {info && !info.openrouterFromEnv && (
            <div className="mt-3">
              <KeyForm onSaved={() => (load(), onChanged())} />
              {info.openrouter && (
                <button onClick={clear} className="btn-ghost -ml-3 mt-1">
                  Remove saved key
                </button>
              )}
            </div>
          )}
        </section>

        <section className="mt-5">
          <h3 className="text-[14px] font-medium">Telegram</h3>
          <p className="mt-0.5 text-[13px] text-muted">
            {!info ? "…" : info.telegram ? "On. Approvals reach your phone, and you can message any bot from Telegram (send /bot to pick one)." : "Off. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env to get approvals on your phone and chat with bots from there."}
          </p>
        </section>

        {info?.telegram && (
          <section className="mt-5">
            <h3 className="text-[14px] font-medium">Nightly digest</h3>
            <p className="mt-0.5 text-[13px] text-muted">One Telegram message a day with what every bot did. {info.digestFromEnv && "Set by DIGEST_TIME in .env."}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="time"
                value={info.digestTime}
                disabled={info.digestFromEnv}
                onChange={(e) => saveDigest(e.target.value)}
                className="field w-auto"
                aria-label="Digest time"
              />
              <button onClick={() => saveDigest(info.digestTime ? "" : "21:00")} disabled={info.digestFromEnv} className="btn-ghost">
                {info.digestTime ? "Turn off" : "Turn on"}
              </button>
              <button onClick={sendNow} disabled={sending} className="btn-secondary ml-auto">
                {sending ? "Sending…" : "Send now"}
              </button>
            </div>
            {digestMsg && <p className="mt-2 text-[13px] text-muted">{digestMsg}</p>}
          </section>
        )}

        <div className="mt-6 flex justify-end">
          <button onClick={onClose} className="btn-secondary">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
