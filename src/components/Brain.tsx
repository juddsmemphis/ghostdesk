"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const FILES = ["SOUL.md", "MEMORY.md", "ROUTINES.md", "TEAM.md", "PROTOCOL.md"];
/** What each file is called on screen. The file name stays visible in the line beneath, for anyone who edits them on disk. */
const NAME: Record<string, string> = { "SOUL.md": "Who it is", "MEMORY.md": "What it remembers", "ROUTINES.md": "Its schedule", "TEAM.md": "Team notes", "PROTOCOL.md": "House rules" };
const WHAT: Record<string, string> = {
  "SOUL.md": "Who this bot is and its rules.",
  "MEMORY.md": "What it remembers between chats.",
  "ROUTINES.md": "What it does on a schedule.",
  "TEAM.md": "Notes every bot on this desk reads. Shared.",
  "PROTOCOL.md": "How every bot works: read first, on every message. Shared.",
};

/** The brain files, editable in place. Edits on disk show up live. */
export function Brain({ bot }: { bot: string }) {
  const api = (path: string) => `${path}${path.includes("?") ? "&" : "?"}bot=${bot}`;
  const [file, setFile] = useState(FILES[0]);
  const [saved, setSaved] = useState(""); // what is on disk, as far as we know
  const [text, setText] = useState("");
  const [stale, setStale] = useState(false); // changed on disk while we have unsaved edits
  const [enabled, setEnabled] = useState(true); // the protocol, for this bot
  const cur = useRef({ file, saved, text });
  cur.current = { file, saved, text };

  const load = useCallback(
    async (f: string) => {
      const { text, enabled } = await (await fetch(`/api/brain/${f}?bot=${bot}`)).json();
      setSaved(text);
      setText(text);
      setStale(false);
      setEnabled(enabled !== false);
    },
    [bot],
  );

  const toggle = async () => {
    await fetch(api(`/api/brain/${file}`), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !enabled }) });
    setEnabled(!enabled);
  };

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
      if (disk === saved) return; // our own save echoing back
      if (text === saved) (setSaved(disk), setText(disk)); // no local edits: just refresh
      else setStale(true);
    });
    return () => es.close();
  }, [bot]);

  const dirty = text !== saved;
  const save = async () => {
    await fetch(api(`/api/brain/${file}`), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    setSaved(text);
    setStale(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1 px-5 pt-3">
        {FILES.map((f) => (
          <button key={f} onClick={() => setFile(f)} className={`chip ${f === file ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
            {NAME[f]}
          </button>
        ))}
        <button onClick={save} disabled={!dirty} className="btn-primary ml-auto h-8">
          Save
        </button>
      </div>
      <p className="flex items-center gap-2 px-5 pt-2 text-[12px] text-faint">
        {WHAT[file]} <span className="text-faint/70">({file})</span>
        {file === "PROTOCOL.md" && (
          <button onClick={toggle} className={`chip ${enabled ? "bg-raised text-ink" : "text-warning"}`} title="Switch the protocol off for this bot to compare its answers with and without it">
            {enabled ? "On for this bot" : "Off for this bot"}
          </button>
        )}
      </p>
      {stale && (
        <p className="px-5 pt-2 text-[13px] text-warning">
          Changed on disk.{" "}
          <button className="underline" onClick={() => load(file)}>
            Reload and drop my edits
          </button>
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "s") (e.preventDefault(), dirty && save());
        }}
        spellCheck={false}
        aria-label={file}
        className="m-5 mt-3 min-h-0 flex-1 resize-none rounded-2xl bg-surface p-4 font-mono text-[13px] leading-relaxed outline-none focus:ring-2 focus:ring-control"
      />
    </div>
  );
}
