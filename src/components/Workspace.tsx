"use client";

import { useEffect, useState } from "react";
import { Chat } from "./Chat";
import { Sidebar } from "./Sidebar";

/** Owns which bot is selected. Chat and Sidebar are keyed by bot, so switching gives each bot fresh, isolated state. */
export function Workspace() {
  const [bots, setBots] = useState<string[] | null>(null);
  const [bot, setBot] = useState("default");

  useEffect(() => {
    fetch("/api/bots").then((r) => r.json()).then((d: { bots: string[] }) => {
      setBots(d.bots);
      const saved = localStorage.getItem("ghostdesk.bot");
      if (saved && d.bots.includes(saved)) setBot(saved);
    });
  }, []);

  const choose = (id: string) => {
    setBot(id);
    localStorage.setItem("ghostdesk.bot", id);
  };

  /** Returns an error message, or undefined on success. */
  const create = async (id: string) => {
    const res = await fetch("/api/bots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const body = await res.json();
    if (!res.ok) return body.error as string;
    setBots(body.bots);
    choose(id.trim().toLowerCase());
  };

  if (!bots) return null;
  return (
    <main className="grid h-screen grid-cols-1 lg:grid-cols-[minmax(24rem,1fr)_minmax(28rem,52%)]">
      <Chat key={`chat-${bot}`} bot={bot} bots={bots} onBot={choose} onCreate={create} />
      <Sidebar key={`side-${bot}`} bot={bot} />
    </main>
  );
}
