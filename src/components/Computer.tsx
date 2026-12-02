"use client";

import { useCallback, useEffect, useState } from "react";

type Status = {
  docker: boolean;
  image: "missing" | "building" | "ready";
  state: "absent" | "stopped" | "running";
  vncPort: number | null;
  screenReady: boolean;
  hasSnapshot: boolean;
  buildLog: string;
  error?: string;
};

/** The bot's live desktop, filling the middle column. */
export function Computer({ bot, onBack }: { bot: string; onBack: () => void }) {
  const api = `/api/computer?bot=${bot}`;
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [control, setControl] = useState(false); // false = view-only
  const [confirmRewind, setConfirmRewind] = useState(false);
  const [err, setErr] = useState("");
  const [reload, setReload] = useState(0); // bumping this remounts the noVNC iframe, which reconnects it

  const refresh = useCallback(async () => {
    setS(await (await fetch(api)).json());
  }, [api]);

  // Poll: fast while the image builds or the screen is coming up, slower otherwise.
  const building = s?.image === "building";
  const settling = s?.state === "running" && !s.screenReady;
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, building || settling ? 1500 : 4000);
    return () => clearInterval(t);
  }, [refresh, building, settling]);

  const act = async (action: string) => {
    setBusy(action);
    setErr("");
    const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const body = await res.json();
    if (!res.ok) setErr(body.error);
    else setS(body);
    if (action === "stop" || action === "rewind") setControl(false);
    // start/snapshot/rewind can drop or replace the VNC connection: always reconnect afterwards.
    if (action !== "stop") setReload((r) => r + 1);
    setConfirmRewind(false);
    setBusy("");
  };

  const running = s?.state === "running";
  const showScreen = running && s.screenReady && !!s.vncPort;
  const badge = !s ? "…" : !s.docker ? "Docker is off" : building ? "Building image…" : running ? (s.screenReady ? "Awake" : "Waking up…") : s.state === "stopped" ? "Resting" : "Off";
  // view_only is a noVNC client flag: toggling reloads the iframe, the desktop itself keeps running.
  const src = showScreen ? `http://127.0.0.1:${s.vncPort}/vnc.html?autoconnect=true&reconnect=true&resize=scale&view_only=${!control}` : "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-16 shrink-0 flex-wrap items-center gap-2 border-b border-rule px-4 md:px-6">
        <button onClick={onBack} className="btn-ghost -ml-2">
          Back to chat
        </button>
        <span className="flex items-center gap-2 text-[13px] text-muted">
          <span className={`h-2 w-2 rounded-full ${running && s?.screenReady ? "bg-accent" : building || running ? "bg-warning" : "bg-control"}`} />
          {badge}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <button disabled={!s?.docker || !!busy || building} onClick={() => act(running ? "stop" : "start")} className="btn-secondary h-8">
            {busy === "start" ? "Starting…" : running ? "Put to sleep" : "Wake up"}
          </button>
          <button disabled={!showScreen} onClick={() => setControl((c) => !c)} className={`h-8 ${control ? "btn-primary" : "btn-secondary"}`} title="View only vs your mouse and keyboard">
            {control ? "Hand back" : "Take control"}
          </button>
          <button disabled={!showScreen} onClick={() => setReload((r) => r + 1)} className="btn-ghost h-8" title="Reconnect the screen">
            Refresh
          </button>
          <button disabled={!s || s.state === "absent" || !!busy} onClick={() => act("snapshot")} className="btn-ghost h-8">
            {busy === "snapshot" ? "Saving…" : "Snapshot"}
          </button>
          <button
            disabled={!s?.hasSnapshot || !!busy}
            onClick={() => (confirmRewind ? act("rewind") : setConfirmRewind(true))}
            onBlur={() => setConfirmRewind(false)}
            className={`h-8 ${confirmRewind ? "btn-primary" : "btn-ghost"}`}
          >
            {busy === "rewind" ? "Rewinding…" : confirmRewind ? "Confirm rewind?" : "Rewind"}
          </button>
        </span>
      </header>

      {(err || s?.error) && <p className="px-6 py-2 text-[13px] text-negative">{err || s?.error}</p>}
      {control && <p className="px-6 py-2 text-[13px] text-warning">You have the mouse and keyboard. Hand back when you are done, for example after a 2FA login.</p>}

      <div className="relative min-h-0 flex-1 bg-black">
        {src ? (
          <iframe key={`${src}#${reload}`} src={src} title="Bot computer" className="h-full w-full border-0" allow="clipboard-read; clipboard-write" />
        ) : (
          <div className="mx-auto max-w-md p-8 text-[14px] text-muted">
            {building ? (
              <>
                <p>Building the bot computer image. The first time takes several minutes.</p>
                <pre className="mt-3 whitespace-pre-wrap font-mono text-[11px] text-faint">{s?.buildLog.slice(-600)}</pre>
              </>
            ) : running ? (
              "Waiting for the desktop to come up…"
            ) : !s?.docker && s ? (
              "Docker Desktop is not running. Start it, then wake the bot up."
            ) : s?.image === "missing" ? (
              "Press Wake up. The image is built on first use."
            ) : (
              "The screen appears here once the computer is awake."
            )}
          </div>
        )}
      </div>
    </div>
  );
}
