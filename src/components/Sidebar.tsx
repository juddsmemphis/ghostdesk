"use client";

import { useState } from "react";
import { Brain } from "./Brain";
import { Computer } from "./Computer";

const TABS = ["Computer", "Brain"] as const;

/** Both panels stay mounted (hidden when inactive) so the VNC session and unsaved edits survive tab switches. */
export function Sidebar({ bot }: { bot: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Computer");
  const pane = (t: string) => (t === tab ? "flex min-h-0 flex-1 flex-col" : "hidden");
  return (
    <aside className="hidden min-h-0 flex-col border-l border-zinc-800 lg:flex">
      <nav className="flex gap-1 border-b border-zinc-800 px-3 pt-2">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-t px-3 py-1.5 text-sm ${t === tab ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-100"}`}
          >
            {t}
          </button>
        ))}
      </nav>
      <div className={pane("Computer")}><Computer bot={bot} /></div>
      <div className={pane("Brain")}><Brain bot={bot} /></div>
    </aside>
  );
}
