"use client";

import { useState } from "react";

export function BotSwitcher({ bot, bots, onBot, onCreate }: { bot: string; bots: string[]; onBot: (id: string) => void; onCreate: (id: string) => Promise<string | undefined> }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");

  if (adding) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={async (e) => {
          e.preventDefault();
          const error = await onCreate(name);
          if (error) return setErr(error);
          setAdding(false);
          setName("");
          setErr("");
        }}
      >
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="new-bot-id"
          className="w-32 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm outline-none focus:border-indigo-500"
        />
        <button className="rounded bg-indigo-600 px-2 py-1 text-xs">Create</button>
        <button type="button" onClick={() => (setAdding(false), setErr(""))} className="text-xs text-zinc-400">Cancel</button>
        {err && <span className="max-w-48 truncate text-xs text-red-400" title={err}>{err}</span>}
      </form>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <select value={bot} onChange={(e) => onBot(e.target.value)} className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm" aria-label="Bot">
        {bots.map((b) => <option key={b} value={b}>{b}</option>)}
      </select>
      <button onClick={() => setAdding(true)} title="New bot" className="rounded border border-zinc-700 px-2 py-1 text-sm text-zinc-300 hover:text-white">+</button>
    </div>
  );
}
