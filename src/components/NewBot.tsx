"use client";

import { useState } from "react";
import { Ghost } from "./Ghost";
import { useEscape } from "./useEscape";

const KINDS: Record<string, { title: string; blurb: string }> = {
  default: { title: "Assistant", blurb: "A plain, direct helper. Good first bot." },
  researcher: { title: "Researcher", blurb: "Reads the web in its own browser and writes findings to files." },
  watcher: { title: "Watcher", blurb: "Runs on a schedule, checks on things, reports what changed." },
};

type Props = { templates: string[]; onCreate: (name: string, template: string) => Promise<string | undefined>; onClose: () => void };

/** The create-a-bot sheet: a name and a personality. The id is made from the name on the server. */
export function NewBot({ templates, onCreate, onClose }: Props) {
  useEscape(onClose);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("default");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const preview = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "ghost";

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <form
        className="w-full max-w-md rounded-card bg-surface p-6"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const error = await onCreate(name, kind);
          setBusy(false);
          if (error) setErr(error);
        }}
      >
        <div className="flex items-center gap-4">
          <Ghost id={preview} size={56} />
          <div>
            <h2 className="text-[20px] font-semibold">New bot</h2>
            <p className="text-[13px] text-muted">It gets its own memory, files and computer.</p>
          </div>
        </div>

        <label className="mt-6 block text-[13px] text-muted">
          Name
          <input
            autoFocus
            value={name}
            onChange={(e) => (setName(e.target.value), setErr(""))}
            placeholder="Scout"
            className="field mt-1"
          />
        </label>

        <fieldset className="mt-5">
          <legend className="text-[13px] text-muted">Personality</legend>
          <div className="mt-1 space-y-1">
            {templates.map((t) => (
              <label key={t} className={`flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 ${kind === t ? "bg-raised" : "hover:bg-raised/60"}`}>
                <input type="radio" name="kind" value={t} checked={kind === t} onChange={() => setKind(t)} className="mt-1 accent-white" />
                <span>
                  <span className="block text-[14px] font-medium">{KINDS[t]?.title ?? t}</span>
                  <span className="block text-[13px] text-muted">{KINDS[t]?.blurb ?? "Custom template from the templates folder."}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {err && <p className="mt-3 text-[13px] text-negative">{err}</p>}
        <div className="mt-6 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button disabled={!name.trim() || busy} className="btn-primary">
            {busy ? "Creating…" : "Create bot"}
          </button>
        </div>
      </form>
    </div>
  );
}
