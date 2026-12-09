"use client";

import { Ghost, botName } from "./Ghost";
import type { BotSummary } from "@/server/summary";

/** "9 min", "2 h", "Yesterday", "Mon", or the date. */
export function ago(ms: number, now = Date.now()) {
  if (!ms) return "";
  const s = (now - ms) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 172800) return "Yesterday";
  const d = new Date(ms);
  return s < 7 * 86400 ? d.toLocaleDateString(undefined, { weekday: "short" }) : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type Props = {
  bots: BotSummary[];
  current: string;
  unread: Set<string>;
  onPick: (id: string) => void;
  onNew: () => void;
  onSettings: () => void;
  onVault: () => void;
  onHelp: () => void;
};

export function Rail({ bots, current, unread, onPick, onNew, onSettings, onVault, onHelp }: Props) {
  return (
    <nav className="flex h-full min-h-0 flex-col border-r border-rule" aria-label="Bots">
      <div className="flex h-16 items-center gap-2 px-5">
        <Ghost id="default" size={22} />
        <span className="text-[15px] font-semibold">GhostDesk</span>
        <button onClick={onNew} className="btn-primary ml-auto h-8 px-3 text-[13px]">
          New bot
        </button>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        {bots.map((b) => {
          const active = b.id === current;
          const fresh = unread.has(b.id);
          return (
            <li key={b.id}>
              <button
                onClick={() => onPick(b.id)}
                aria-current={active ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${active ? "bg-raised" : "hover:bg-surface"}`}
              >
                <Ghost id={b.id} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={`truncate text-[14px] ${active || fresh ? "font-semibold text-ink" : "font-medium text-ink"}`}>{botName(b.id)}</span>
                    <span className="ml-auto shrink-0 text-[12px] text-faint">{ago(b.updatedAt)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {b.pending ? (
                      <span className="rounded-full bg-[#222a10] px-2 py-0.5 text-[12px] font-medium text-accent">Needs you</span>
                    ) : (
                      <span className={`truncate text-[13px] ${fresh ? "text-ink" : "text-muted"}`}>{b.preview || "No messages yet"}</span>
                    )}
                    {fresh && !b.pending && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="flex h-12 items-center gap-4 px-5 text-[13px] text-muted">
        <button onClick={onVault} className="hover:text-ink">
          Vault
        </button>
        <button onClick={onSettings} className="hover:text-ink">
          Settings
        </button>
        <button onClick={onHelp} className="ml-auto hover:text-ink">
          Help
        </button>
      </div>
    </nav>
  );
}
