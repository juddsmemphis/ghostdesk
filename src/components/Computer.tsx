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

export function Computer({ bot }: { bot: string }) {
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
  const badge = !s ? "…" : !s.docker ? "Docker offline" : building ? "Building image…" : running ? (s.screenReady ? "Running" : "Starting…") : s.state === "stopped" ? "Stopped" : "Off";
  const dot = running && s?.screenReady ? "bg-emerald-500" : building || running ? "bg-amber-400" : "bg-zinc-500";
  // view_only is a noVNC client flag: toggling reloads the iframe, the desktop itself keeps running.
  const src = showScreen ? `http://127.0.0.1:${s.vncPort}/vnc.html?autoconnect=true&reconnect=true&resize=scale&view_only=${!control}` : "";
  const btn = "rounded px-3 py-1 text-xs disabled:opacity-30";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-3 py-2">
        <span className="flex items-center gap-1.5 rounded-full bg-zinc-800 px-2 py-1 text-xs">
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          {badge}
        </span>
        <button
          disabled={!s?.docker || !!busy || building}
          onClick={() => act(running ? "stop" : "start")}
          className={`${btn} ${running ? "bg-zinc-700" : "bg-indigo-600"}`}
        >
          {busy === "start" ? "Starting…" : running ? "Stop Computer" : "Start Computer"}
        </button>
        <button
          disabled={!showScreen}
          onClick={() => setControl((c) => !c)}
          className={`${btn} ${control ? "bg-amber-500 text-black" : "bg-zinc-700"}`}
          title="View only vs interactive mouse and keyboard"
        >
          {control ? "Hand Back" : "Take Control"}
        </button>
        <button disabled={!showScreen} onClick={() => setReload((r) => r + 1)} className={`${btn} bg-zinc-700`} title="Reconnect the screen">
          Refresh Screen
        </button>
        <span className="ml-auto flex gap-2">
          <button disabled={!s || s.state === "absent" || !!busy} onClick={() => act("snapshot")} className={`${btn} bg-zinc-700`}>
            {busy === "snapshot" ? "Saving…" : "Snapshot"}
          </button>
          <button
            disabled={!s?.hasSnapshot || !!busy}
            onClick={() => (confirmRewind ? act("rewind") : setConfirmRewind(true))}
            onBlur={() => setConfirmRewind(false)}
            className={`${btn} ${confirmRewind ? "bg-red-600" : "bg-zinc-700"}`}
          >
            {busy === "rewind" ? "Rewinding…" : confirmRewind ? "Confirm rewind?" : "Rewind"}
          </button>
        </span>
      </div>

      {(err || s?.error) && <p className="bg-red-500/10 px-3 py-1 text-xs text-red-300">{err || s?.error}</p>}
      {control && <p className="bg-amber-500/10 px-3 py-1 text-xs text-amber-300">You have control. Click Hand Back when you are done (for example after a 2FA login).</p>}

      <div className="relative min-h-0 flex-1 bg-black">
        {src ? (
          <iframe key={`${src}#${reload}`} src={src} title="Bot computer" className="h-full w-full border-0" allow="clipboard-read; clipboard-write" />
        ) : (
          <div className="p-4 text-xs text-zinc-500">
            {building ? (
              <>
                <p className="mb-2">Building the bot computer image (first run takes several minutes)…</p>
                <pre className="whitespace-pre-wrap font-mono text-[10px] text-zinc-600">{s?.buildLog.slice(-600)}</pre>
              </>
            ) : running ? (
              "Waiting for the desktop to come up…"
            ) : s?.image === "missing" && s.docker ? (
              "Press Start Computer. The image is built on first use."
            ) : (
              "The bot's screen appears here once its computer is running."
            )}
          </div>
        )}
      </div>
    </div>
  );
}
