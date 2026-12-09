"use client";

import { useState } from "react";
import type { Recipe } from "./recipes";

type Model = { id: string; label: string };
type Props = { bot: string; models: Model[]; preset?: Recipe; onSaved: () => void; onCancel: () => void };

const WHEN = [
  { id: "daily", label: "Every day" },
  { id: "weekdays", label: "Weekdays" },
  { id: "weekly", label: "Once a week" },
  { id: "hourly", label: "Every hour" },
  { id: "cron", label: "Custom (cron)" },
] as const;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Build the 5-field cron line from the picker. Exported for the test. */
export function toCron(when: string, time: string, day: number, custom: string): string {
  const [h, m] = time.split(":").map((n) => String(Number(n)));
  switch (when) {
    case "daily":
      return `${m} ${h} * * *`;
    case "weekdays":
      return `${m} ${h} * * 1-5`;
    case "weekly":
      return `${m} ${h} * * ${day}`;
    case "hourly":
      return "0 * * * *";
    default:
      return custom.trim();
  }
}

/** The routine form: writes a `## name` section into ROUTINES.md so nobody has to learn the file format first. */
export function RoutineForm({ bot, models, preset, onSaved, onCancel }: Props) {
  const [name, setName] = useState(preset?.name ?? "");
  const [when, setWhen] = useState<(typeof WHEN)[number]["id"]>(preset?.when ?? "weekdays");
  const [time, setTime] = useState(preset?.time ?? "08:00");
  const [day, setDay] = useState(preset?.day ?? 1);
  const [custom, setCustom] = useState("");
  const [prompt, setPrompt] = useState(preset?.prompt ?? "");
  const [model, setModel] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-3 px-4 py-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await fetch(`/api/routines?bot=${bot}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, cron: toCron(when, time, day, custom), prompt, model }),
        });
        setBusy(false);
        if (!res.ok) return setErr((await res.json()).error);
        onSaved();
      }}
    >
      <label className="block text-[13px] text-muted">
        Name
        <input autoFocus value={name} onChange={(e) => (setName(e.target.value), setErr(""))} placeholder="Morning summary" className="field mt-1" />
      </label>

      <div className="text-[13px] text-muted">
        When
        <div className="mt-1 flex flex-wrap gap-1">
          {WHEN.map((w) => (
            <button type="button" key={w.id} onClick={() => setWhen(w.id)} className={`chip ${w.id === when ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
              {w.label}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          {(when === "daily" || when === "weekdays" || when === "weekly") && (
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="field w-auto" aria-label="Time" />
          )}
          {when === "weekly" && (
            <select value={day} onChange={(e) => setDay(Number(e.target.value))} className="field w-auto" aria-label="Day of the week">
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          )}
          {when === "cron" && <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="*/30 9-17 * * 1-5" className="field font-mono" aria-label="Cron expression" />}
        </div>
      </div>

      <label className="block text-[13px] text-muted">
        What to do
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="Summarize the notes in /workspace and list today's priorities." className="field mt-1 h-auto resize-none py-2" />
      </label>

      {models.length > 1 && (
        <label className="block text-[13px] text-muted">
          Model
          <select value={model} onChange={(e) => setModel(e.target.value)} className="field mt-1">
            <option value="">Same as the chat</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {err && <p className="text-[13px] text-negative">{err}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className="btn-ghost">
          Cancel
        </button>
        <button disabled={busy || !name.trim() || !prompt.trim()} className="btn-primary">
          {busy ? "Saving…" : "Save job"}
        </button>
      </div>
    </form>
  );
}
