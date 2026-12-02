"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const FILES = ["SOUL.md", "MEMORY.md", "ROUTINES.md"];

type RoutineInfo = { errors: string[]; routines: { name: string; cron: string; last: { at: number; ok: boolean; error?: string } | null }[] };

export function Brain({ bot }: { bot: string }) {
  const api = (path: string) => `${path}${path.includes("?") ? "&" : "?"}bot=${bot}`;
  const [file, setFile] = useState(FILES[0]);
  const [saved, setSaved] = useState(""); // what is on disk, as far as we know
  const [text, setText] = useState("");
  const [stale, setStale] = useState(false); // changed on disk while we have unsaved edits
  const [info, setInfo] = useState<RoutineInfo | null>(null);
  const cur = useRef({ file, saved, text });
  cur.current = { file, saved, text };

  const loadRoutines = useCallback(async () => {
    setInfo(await (await fetch(`/api/routines?bot=${bot}`)).json());
  }, [bot]);

  const load = useCallback(async (f: string) => {
    const { text } = await (await fetch(`/api/brain/${f}?bot=${bot}`)).json();
    setSaved(text);
    setText(text);
    setStale(false);
    if (f === "ROUTINES.md") loadRoutines();
  }, [bot, loadRoutines]);

  useEffect(() => {
    load(file);
  }, [file, load]);

  // Disk edits (your editor, or the bot's `remember` tool) show up live.
  useEffect(() => {
    const es = new EventSource(`/api/brain/events?bot=${bot}`);
    es.addEventListener("change", async (e) => {
      const { file, saved, text } = cur.current;
      if ((e as MessageEvent).data !== file) return;
      const disk = (await (await fetch(`/api/brain/${file}?bot=${bot}`)).json()).text as string;
      if (file === "ROUTINES.md") loadRoutines();
      if (disk === saved) return; // our own save echoing back
      if (text === saved) (setSaved(disk), setText(disk)); // no local edits: just refresh
      else setStale(true);
    });
    return () => es.close();
  }, [bot, loadRoutines]);

  const dirty = text !== saved;
  const save = async () => {
    await fetch(api(`/api/brain/${file}`), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    setSaved(text);
    setStale(false);
    if (file === "ROUTINES.md") loadRoutines();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-zinc-800 px-3 py-2">
        {FILES.map((f) => (
          <button key={f} onClick={() => setFile(f)} className={`rounded px-2 py-1 text-xs ${f === file ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-100"}`}>
            {f}
          </button>
        ))}
        <button onClick={save} disabled={!dirty} className="ml-auto rounded bg-indigo-600 px-3 py-1 text-xs disabled:opacity-30">Save</button>
      </div>
      {stale && (
        <p className="bg-amber-500/10 px-3 py-1 text-xs text-amber-300">
          Changed on disk.{" "}
          <button className="underline" onClick={() => load(file)}>Reload (discard my edits)</button>
        </p>
      )}
      {file === "ROUTINES.md" && info && (
        <div className="space-y-0.5 border-b border-zinc-800 px-3 py-1.5 text-xs">
          <p className="text-zinc-400">
            {info.routines.length === 0 ? "No routines scheduled." : `${info.routines.length} scheduled (runs while GhostDesk is running):`}
          </p>
          {info.routines.map((r) => (
            <p key={r.name} className="text-zinc-300">
              {r.name} <code className="text-indigo-300">{r.cron}</code>
              {r.last && <span className={r.last.ok ? "text-zinc-500" : "text-red-400"}> · last run {new Date(r.last.at).toLocaleTimeString()}{r.last.ok ? "" : ` failed: ${r.last.error}`}</span>}
            </p>
          ))}
          {info.errors.map((e) => <p key={e} className="text-red-400">{e}</p>)}
        </div>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") (e.preventDefault(), dirty && save()); }}
        spellCheck={false}
        className="min-h-0 flex-1 resize-none bg-transparent p-3 font-mono text-xs leading-relaxed outline-none"
      />
    </div>
  );
}
