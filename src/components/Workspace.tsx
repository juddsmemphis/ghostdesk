"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BotSummary } from "@/server/summary";
import { Chat } from "./Chat";
import { Computer } from "./Computer";
import { HelpDialog } from "./Help";
import { NewBot } from "./NewBot";
import { Profile } from "./Profile";
import { Rail } from "./Rail";
import { SettingsDialog } from "./Settings";
import { VaultDialog } from "./Vault";

type ComputerStatus = { docker: boolean; image: "missing" | "building" | "ready"; state: "absent" | "stopped" | "running"; screenReady: boolean };
export type ComputerState = "off" | "starting" | "awake" | "building" | "nodocker";

const computerState = (s: ComputerStatus | null): ComputerState =>
  !s ? "off" : !s.docker ? "nodocker" : s.image === "building" ? "building" : s.state === "running" ? (s.screenReady ? "awake" : "starting") : "off";

const SEEN_KEY = "ghostdesk.seen";
const readSeen = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
  } catch {
    return {};
  }
};

/**
 * The desk: a rail of bots, the open bot's chat (or its screen), and its profile. Owns which bot is selected,
 * which bots have unread activity, and the small-screen region switching.
 */
export function Workspace() {
  const [bots, setBots] = useState<BotSummary[] | null>(null);
  const [templates, setTemplates] = useState<string[]>(["default"]);
  const [bot, setBot] = useState("default");
  const [view, setView] = useState<"chat" | "screen">("chat");
  const [region, setRegion] = useState<"rail" | "chat">("chat"); // phones show one region at a time
  const [profileOpen, setProfileOpen] = useState(false); // below 1100px the profile is a sheet
  const [newBot, setNewBot] = useState(false);
  const [settings, setSettings] = useState(false);
  const [vault, setVault] = useState(false);
  const [help, setHelp] = useState(false);
  const [computer, setComputer] = useState<ComputerStatus | null>(null);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const seen = useRef<Record<string, number>>({});

  const loadBots = useCallback(async () => {
    const d = (await (await fetch("/api/bots")).json()) as { bots: BotSummary[]; templates: string[] };
    setTemplates(d.templates);
    setBots(d.bots);
    return d.bots;
  }, []);

  useEffect(() => {
    seen.current = readSeen();
    loadBots().then((list) => {
      const saved = localStorage.getItem("ghostdesk.bot");
      if (saved && list.some((b) => b.id === saved)) setBot(saved);
      // First visit: nothing is unread yet.
      for (const b of list) seen.current[b.id] ??= b.updatedAt;
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen.current));
    });
    const t = setInterval(loadBots, 5000);
    return () => clearInterval(t);
  }, [loadBots]);

  // What the open bot shows is seen; everything else that moved since is unread.
  const current = bots?.find((b) => b.id === bot);
  useEffect(() => {
    if (!current) return;
    seen.current[bot] = current.updatedAt;
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen.current));
  }, [bot, current]);
  const unread = new Set((bots ?? []).filter((b) => b.id !== bot && b.updatedAt > (seen.current[b.id] ?? 0)).map((b) => b.id));

  useEffect(() => {
    let live = true;
    const tick = async () => {
      const s = await (await fetch(`/api/computer?bot=${bot}`)).json().catch(() => null);
      if (live) setComputer(s);
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => (live = false, clearInterval(t));
  }, [bot]);

  const choose = (id: string) => {
    setBot(id);
    setView("chat");
    setRegion("chat");
    setProfileOpen(false);
    localStorage.setItem("ghostdesk.bot", id);
  };

  /** Returns an error message, or undefined on success. */
  const create = async (name: string, template: string, answers?: Record<string, string>) => {
    const res = await fetch("/api/bots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, template, answers }) });
    const body = await res.json();
    if (!res.ok) return body.error as string;
    setBots(body.bots);
    setNewBot(false);
    choose(body.id);
  };

  const cstate = computerState(computer);
  const toggleScreen = async () => {
    if (view === "screen") return setView("chat");
    setView("screen");
    setProfileOpen(false);
    if (cstate === "off") await fetch(`/api/computer?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
  };

  if (!bots) return null;
  const railCls = region === "rail" ? "flex" : "hidden md:flex";
  const mainCls = region === "chat" ? "flex" : "hidden md:flex";

  return (
    <main className="grid h-screen grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)] desk:grid-cols-[280px_minmax(0,1fr)_340px]">
      <div className={`${railCls} min-h-0 min-w-0 flex-col`}>
        <Rail bots={bots} current={bot} unread={unread} onPick={choose} onNew={() => setNewBot(true)} onSettings={() => setSettings(true)} onVault={() => setVault(true)} onHelp={() => setHelp(true)} />
      </div>

      <div className={`${mainCls} min-h-0 min-w-0 flex-col`}>
        {view === "screen" ? (
          <Computer bot={bot} onBack={() => setView("chat")} />
        ) : (
          <Chat
            key={`chat-${bot}-${settingsVersion}`}
            bot={bot}
            bots={bots.map((b) => b.id)}
            computer={cstate}
            onBack={() => setRegion("rail")}
            onProfile={() => setProfileOpen(true)}
          />
        )}
      </div>

      <div className={`${profileOpen ? "fixed inset-0 z-30 flex bg-ground md:left-auto md:w-[340px]" : "hidden"} min-h-0 flex-col desk:static desk:flex desk:w-auto`}>
        <Profile key={`profile-${bot}`} bot={bot} computer={cstate} screenOpen={view === "screen"} onToggleScreen={toggleScreen} onClose={profileOpen ? () => setProfileOpen(false) : undefined} />
      </div>

      {newBot && <NewBot templates={templates} onCreate={create} onClose={() => setNewBot(false)} />}
      {help && <HelpDialog onClose={() => setHelp(false)} />}
      {vault && <VaultDialog bots={(bots ?? []).map((b) => b.id)} onClose={() => setVault(false)} />}
      {settings && <SettingsDialog onClose={() => setSettings(false)} onChanged={() => setSettingsVersion((v) => v + 1)} />}
    </main>
  );
}
