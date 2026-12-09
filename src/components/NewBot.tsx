"use client";

import { useState } from "react";
import { Ghost } from "./Ghost";
import { useEscape } from "./useEscape";

const KINDS: Record<string, { title: string; blurb: string }> = {
  default: { title: "Assistant", blurb: "A plain, direct helper. Good first bot." },
  researcher: { title: "Researcher", blurb: "Reads the web in its own browser and writes findings to files." },
  watcher: { title: "Watcher", blurb: "Runs on a schedule, checks on things, reports what changed." },
  client: { title: "Client", blurb: "Works for one client. You tell it what to avoid and what the team knows; it keeps their rules." },
};

/** The three questions that matter most in a client interview, plus the business in a sentence. Each line you write becomes one bullet in the bot's Soul, in your words. */
const INTERVIEW = [
  { key: "business", label: "What does the client do, and what does winning look like?", hint: "Two or three sentences." },
  { key: "scar", label: "What did their last agency, contractor or bot do that annoyed them?", hint: "One line each. These become hard rules." },
  { key: "tribal", label: "What does everyone on their team know that nobody wrote down?", hint: "One line each. Things a new hire gets wrong in month one." },
  { key: "wildcard", label: "Anything I should have asked?", hint: "Optional." },
] as const;

type Props = { templates: string[]; onCreate: (name: string, template: string, answers?: Record<string, string>) => Promise<string | undefined>; onClose: () => void };

/** The create-a-bot sheet: a name and a personality. The id is made from the name on the server. */
export function NewBot({ templates, onCreate, onClose }: Props) {
  useEscape(onClose);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("default");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const preview = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "ghost";

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <form
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-card bg-surface p-6"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const error = await onCreate(name, kind, kind === "client" ? answers : undefined);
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

        {kind === "client" && (
          <div className="mt-4 space-y-3">
            {INTERVIEW.map((q) => (
              <label key={q.key} className="block text-[13px] text-muted">
                {q.label} <span className="text-faint">{q.hint}</span>
                <textarea
                  value={answers[q.key] ?? ""}
                  onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })}
                  rows={3}
                  className="field mt-1 resize-none text-ink"
                />
              </label>
            ))}
          </div>
        )}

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
