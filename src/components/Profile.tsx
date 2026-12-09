"use client";

import { Connectors } from "./Connectors";
import { useCallback, useEffect, useRef, useState } from "react";
import { Brain } from "./Brain";
import { Hint } from "./Help";
import { RECIPES, type Recipe, recipeReady } from "./recipes";
import { Ghost, botName } from "./Ghost";
import { ago } from "./Rail";
import { RoutineForm } from "./RoutineForm";

const TABS = ["Activity", "Library", "Brain"] as const;
/** What each tab is called on screen; the technical name stays in the code and the docs. */
const TAB_NAME: Record<(typeof TABS)[number], string> = { Activity: "Activity", Library: "Library", Brain: "Personality" };

/** A section heading: the plain name first, the technical name small after it so power users still find things. */
function Label({ plain, tech, hint, className = "" }: { plain: string; tech?: string; hint?: string; className?: string }) {
  return (
    <h3 className={`section-label ${className}`}>
      <span className="text-[13px] font-medium text-muted">{plain}</span>
      {tech && <span> · {tech}</span>}
      {hint && <Hint text={hint} about={plain} />}
    </h3>
  );
}
type Tab = (typeof TABS)[number];

type RoutineInfo = { errors: string[]; routines: { name: string; cron: string; when: string; paused: boolean; last: { at: number; ok: boolean; error?: string; waiting?: boolean } | null }[] };
type FileEntry = { path: string; size: number; mtime: number };
type ComputerState = "off" | "starting" | "awake" | "building" | "nodocker";

const KINDS = { All: () => true, Pages: (p: string) => /\.(md|txt|html|pdf|docx?)$/i.test(p), Media: (p: string) => /\.(png|jpe?g|gif|webp|svg|mp4|mp3)$/i.test(p), Files: (p: string) => /\.(csv|xlsx?|json|zip|py|js|ts)$/i.test(p) } as const;

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

type Props = { bot: string; computer: ComputerState; screenOpen: boolean; onToggleScreen: () => void; onClose?: () => void };

/** The right panel: who this bot is, what it is doing, what it has made, and its brain files. */
export function Profile({ bot, computer, screenOpen, onToggleScreen, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("Activity");
  const awake = computer === "awake";
  const status = computer === "awake" ? "Awake · computer running" : computer === "starting" ? "Waking up…" : computer === "building" ? "Building its computer…" : "Resting";

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-rule">
      <div className="flex h-16 items-center px-5">
        {onClose && (
          <button onClick={onClose} className="btn-ghost -ml-2" aria-label="Close profile">
            Close
          </button>
        )}
      </div>
      <div className="flex flex-col items-center px-5 pb-5">
        <Ghost id={bot} size={72} awake={awake} />
        <h2 className="mt-3 text-[20px] font-semibold">{botName(bot)}</h2>
        <p className="mt-0.5 text-[13px] text-muted">
          {awake && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-accent align-middle" />}
          {status}
        </p>
      </div>

      <div className="flex gap-1 px-5" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)} className={`tab ${t === tab ? "text-ink" : "text-faint hover:text-muted"}`}>
            {TAB_NAME[t]}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "Activity" && <Activity bot={bot} computer={computer} screenOpen={screenOpen} onToggleScreen={onToggleScreen} onBrain={() => setTab("Brain")} />}
        {tab === "Library" && <Library bot={bot} />}
        {tab === "Brain" && (
          <div className="flex h-full min-h-0 flex-col">
            <Brain bot={bot} />
          </div>
        )}
      </div>
    </aside>
  );
}

function Activity({ bot, computer, screenOpen, onToggleScreen, onBrain }: { bot: string; computer: ComputerState; screenOpen: boolean; onToggleScreen: () => void; onBrain: () => void }) {
  const [info, setInfo] = useState<RoutineInfo | null>(null);
  const load = useCallback(async () => setInfo(await (await fetch(`/api/routines?bot=${bot}`)).json()), [bot]);
  useEffect(() => {
    load();
    const es = new EventSource(`/api/brain/events?bot=${bot}`);
    es.addEventListener("change", (e) => (e as MessageEvent).data === "ROUTINES.md" && load());
    return () => es.close();
  }, [bot, load]);

  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false); // choosing a ready-made job before the form
  const [preset, setPreset] = useState<Recipe | undefined>();
  const [connected, setConnected] = useState<string[]>([]);
  useEffect(() => {
    if (picking) fetch(`/api/mcp?bot=${bot}&names=1`).then((r) => r.json()).then((d) => setConnected(d.names ?? [])).catch(() => {});
  }, [picking, bot]);
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    if (adding && models.length === 0) fetch("/api/models").then((r) => r.json()).then((d) => setModels(d.models));
  }, [adding, models.length]);

  const toggle = async (name: string, paused: boolean) => {
    const res = await fetch(`/api/routines?bot=${bot}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, paused }) });
    if (res.ok) setInfo(await res.json());
  };
  const remove = async (name: string) => {
    if (!confirm(`Remove the routine "${name}"?`)) return;
    const res = await fetch(`/api/routines?bot=${bot}&name=${encodeURIComponent(name)}`, { method: "DELETE" });
    if (res.ok) setInfo(await res.json());
  };

  const screenLabel = computer === "nodocker" ? "Docker is off" : computer === "awake" ? (screenOpen ? "Back to chat" : "Open screen") : screenOpen ? "Back to chat" : "Wake up";

  return (
    <div className="space-y-5 px-5 py-4">
      <section>
        <Label plain="Scheduled jobs" tech="Routines" hint="Things the bot does by itself on a timetable. Anything risky still waits for your approval in the chat." />
        <div className="card">
          {!info ? (
            <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
          ) : info.routines.length === 0 && !adding ? (
            <div className="px-4 py-4">
              <p className="text-[14px]">No scheduled jobs yet.</p>
              <p className="mt-1 text-[13px] text-muted">A scheduled job is something this bot does by itself on a timetable, like a morning summary or a daily check on a website.</p>
            </div>
          ) : (
            info.routines.map((r) => (
              <div key={r.name} className="group flex items-center gap-3 px-4 py-3 not-last:border-b not-last:border-rule">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{r.name}</p>
                  <p className="truncate text-[12px] text-faint">
                    {r.paused ? "Paused" : r.when}
                    {r.last && ` · ${r.last.waiting ? "waiting for your approval" : r.last.ok ? "ran" : "failed"} ${ago(r.last.at)}`}
                  </p>
                </div>
                <button onClick={() => remove(r.name)} className="shrink-0 text-[12px] text-faint hover:text-negative" aria-label={`Remove ${r.name}`}>
                  Remove
                </button>
                <button
                  role="switch"
                  aria-checked={!r.paused}
                  aria-label={`${r.name} ${r.paused ? "paused" : "on"}`}
                  onClick={() => toggle(r.name, !r.paused)}
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${r.paused ? "bg-control" : "bg-ink"}`}
                >
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full transition-[left] ${r.paused ? "left-0.5 bg-ground" : "left-4.5 bg-ground"}`} />
                </button>
              </div>
            ))
          )}
          {info?.errors.map((e) => (
            <p key={e} className="px-4 py-2 text-[12px] text-negative">
              {e}
            </p>
          ))}
          {adding ? (
            <div className="border-t border-rule">
              <RoutineForm key={preset?.id ?? "blank"} bot={bot} models={models} preset={preset} onSaved={() => (setAdding(false), load())} onCancel={() => setAdding(false)} />
            </div>
          ) : picking ? (
            <div className="border-t border-rule">
              <p className="px-4 pt-3 text-[13px] text-muted">Pick one to start from. You can change everything before saving.</p>
              {RECIPES.map((r) => {
                const ready = recipeReady(r, connected);
                return (
                  <div key={r.id} className="px-4 py-3 not-last:border-b not-last:border-rule">
                    <div>
                      <p className="text-[14px] font-medium">{r.title}</p>
                      <p className="text-[12px] text-muted">{r.blurb}</p>
                      {!ready && <p className="text-[12px] text-warning">Needs {r.needs!.label} connected first.</p>}
                    </div>
                    <div className="mt-2 -ml-3 flex gap-2">
                    {!ready && (
                      <button onClick={() => (setPicking(false), document.getElementById("connected-apps")?.scrollIntoView({ behavior: "smooth" }))} aria-label={`Connect ${r.needs!.label}`} className="btn-ghost h-8 shrink-0 text-[13px]">
                        Connect
                      </button>
                    )}
                    <button onClick={() => (setPreset(r), setPicking(false), setAdding(true))} aria-label={`Use ${r.title}`} className="btn-ghost h-8 shrink-0 text-[13px] text-faint">
                      {ready ? "Use" : "Use anyway"}
                    </button>
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center gap-3 border-t border-rule px-4 py-2">
                <button onClick={() => (setPreset(undefined), setPicking(false), setAdding(true))} className="btn-ghost -ml-3 h-8 text-[13px]">
                  Start from blank
                </button>
                <button onClick={() => setPicking(false)} className="ml-auto text-[12px] text-faint hover:text-muted">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            info && (
              <div className="flex items-center gap-3 border-t border-rule px-4 py-2">
                <button onClick={() => setPicking(true)} className="btn-ghost -ml-3 h-8 text-[13px]">
                  Add a scheduled job
                </button>
                <button onClick={onBrain} className="ml-auto text-[12px] text-faint hover:text-muted">
                  Edit in Personality
                </button>
              </div>
            )
          )}
        </div>
      </section>

      <Triggers bot={bot} />
      <Connections bot={bot} />

      <section>
        <Label plain="Its computer" hint="A private computer the bot uses to browse and run commands. It is separate from yours, so it only touches its own files." />
        <div className="card flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-medium">Linux desktop</p>
            <p className="text-[12px] text-faint">
              {computer === "awake" ? "Awake, with a browser you can take over" : computer === "nodocker" ? "Start Docker Desktop to use it" : computer === "building" ? "Building the image (first time only)" : computer === "starting" ? "Starting…" : "Resting until you need it"}
            </p>
          </div>
          <button onClick={onToggleScreen} disabled={computer === "nodocker"} className="btn-secondary shrink-0">
            {screenLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

type HookInfo = { id: string; name: string; prompt: string; fired: number; lastFired?: number };

/** Inbound webhooks: a URL per trigger; whatever is posted to it becomes an event the bot handles with its instructions. */
function Triggers({ bot }: { bot: string }) {
  const [hooks, setHooks] = useState<HookInfo[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [err, setErr] = useState("");
  const [created, setCreated] = useState<{ name: string; url: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(async () => setHooks((await (await fetch(`/api/hooks?bot=${bot}`)).json()).hooks), [bot]);
  useEffect(() => void load(), [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/hooks?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, prompt }) });
    const body = await res.json();
    if (!res.ok) return setErr(body.error);
    setHooks(body.hooks);
    setCreated({ name, url: `${location.origin}${body.path}`, key: body.key });
    setAdding(false);
    setName("");
    setPrompt("");
    setErr("");
  };
  const remove = async (id: string, n: string) => {
    if (!confirm(`Remove the trigger "${n}"? Its URL stops working.`)) return;
    const res = await fetch(`/api/hooks?bot=${bot}&id=${id}`, { method: "DELETE" });
    if (res.ok) setHooks((await res.json()).hooks);
    if (created?.name === n) setCreated(null);
  };
  const copy = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(`${created.url}?key=${created.key}`).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section>
      <Label plain="When something happens" tech="Triggers" />
      <div className="card">
        {hooks === null ? (
          <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
        ) : hooks.length === 0 && !adding && !created ? (
          <div className="px-4 py-4">
            <p className="text-[14px]">Nothing set up yet.</p>
            <p className="mt-1 text-[13px] text-muted">This gives the bot a web address. When another service sends something to it (a form, a payment, a new email through Zapier), the bot wakes up and follows your instructions.</p>
          </div>
        ) : (
          hooks.map((h) => (
            <div key={h.id} className="flex items-center gap-3 px-4 py-3 not-last:border-b not-last:border-rule">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{h.name}</p>
                <p className="truncate text-[12px] text-faint">{h.fired ? `Fired ${h.fired} ${h.fired === 1 ? "time" : "times"} · last ${ago(h.lastFired!)}` : "Never fired yet"}</p>
              </div>
              <button onClick={() => remove(h.id, h.name)} className="shrink-0 text-[12px] text-faint hover:text-negative" aria-label={`Remove ${h.name}`}>
                Remove
              </button>
            </div>
          ))
        )}
        {created && (
          <div className="border-t border-rule px-4 py-3">
            <p className="text-[13px]">Post events for “{created.name}” to this address with the key in an X-Hook-Key header. The key is shown once; copy it now.</p>
            <code className="mt-2 block truncate rounded-xl bg-ground px-3 py-2 font-mono text-[12px] text-muted">{created.url}</code>
            <code className="mt-1 block truncate rounded-xl bg-ground px-3 py-2 font-mono text-[12px] text-muted">{created.key}</code>
            <div className="mt-2 flex items-center gap-2">
              <button onClick={copy} className="btn-secondary h-8 shrink-0">
                {copied ? "Copied" : "Copy address with key"}
              </button>
              <span className="text-[12px] text-faint">for services that can only take a URL</span>
            </div>
            <button onClick={() => setCreated(null)} className="mt-2 text-[12px] text-faint hover:text-muted">
              Done
            </button>
          </div>
        )}
        {adding ? (
          <form onSubmit={create} className="space-y-3 border-t border-rule px-4 py-4">
            <label className="block text-[13px] text-muted">
              Name
              <input autoFocus value={name} onChange={(e) => (setName(e.target.value), setErr(""))} placeholder="New lead from the website" className="field mt-1" />
            </label>
            <label className="block text-[13px] text-muted">
              What to do when it fires
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="Read the lead, draft a short reply, and save it to /workspace/leads.md." className="field mt-1 h-auto resize-none py-2" />
            </label>
            {err && <p className="text-[13px] text-negative">{err}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => (setAdding(false), setErr(""))} className="btn-ghost">
                Cancel
              </button>
              <button disabled={!name.trim() || !prompt.trim()} className="btn-primary">
                Create trigger
              </button>
            </div>
          </form>
        ) : (
          hooks && (
            <div className="border-t border-rule px-4 py-2">
              <button onClick={() => (setAdding(true), setCreated(null))} className="btn-ghost -ml-3 h-8 text-[13px]">
                Add something that wakes it
              </button>
            </div>
          )
        )}
      </div>
    </section>
  );
}

type ConnInfo = { id: string; name: string; type: "http" | "sse" | "stdio"; url?: string; command?: string; enabled: boolean; status: string; tools: string[] };

/** MCP servers attached to this bot: Drive, a notes vault, a database, anything that speaks MCP. Every tool call asks first. */
function Connections({ bot }: { bot: string }) {
  const [conns, setConns] = useState<ConnInfo[] | null>(null);
  const [gallery, setGallery] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<"http" | "stdio">("http");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [headers, setHeaders] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setConns((await (await fetch(`/api/mcp?bot=${bot}`)).json()).connections ?? []), [bot]);
  useEffect(() => void load(), [load]);

  const parseLines = (s: string) =>
    Object.fromEntries(
      s
        .split("\n")
        .map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()])
        .filter(([k]) => k),
    );
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = kind === "http" ? { name, type: "http", url, headers: parseLines(headers) } : { name, type: "stdio", command, args: args.split("\n").map((a) => a.trim()).filter(Boolean) };
    const res = await fetch(`/api/mcp?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) return setErr(data.error);
    setConns(data.connections);
    setAdding(false);
    setName(""), setUrl(""), setHeaders(""), setCommand(""), setArgs(""), setErr("");
  };
  /** Opens the service's own sign-in window, then watches until the connection comes alive (or the window closes). */
  const signIn = (id: string) => {
    const w = window.open(`/api/mcp/oauth/start?bot=${bot}&id=${id}`, "ghostdesk-signin", "width=520,height=720");
    const t = setInterval(async () => {
      await load();
      if (!w || w.closed) clearInterval(t);
    }, 2000);
    setTimeout(() => clearInterval(t), 5 * 60_000);
  };
  const toggle = async (id: string, enabled: boolean) => {
    const res = await fetch(`/api/mcp?bot=${bot}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, enabled }) });
    if (res.ok) setConns((await res.json()).connections);
  };
  const remove = async (id: string, n: string) => {
    if (!confirm(`Disconnect "${n}"?`)) return;
    const res = await fetch(`/api/mcp?bot=${bot}&id=${id}`, { method: "DELETE" });
    if (res.ok) setConns((await res.json()).connections);
  };

  return (
    <section id="connected-apps">
      <Label plain="Connected apps" tech="Connections" hint="Apps you let this bot use, like Gmail or Notion. Every time it uses one, it asks you first." />
      <div className="card">
        {conns === null ? (
          <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
        ) : conns.length === 0 && !adding ? (
          <div className="px-4 py-4">
            <p className="text-[14px]">Nothing connected yet.</p>
            <p className="mt-1 text-[13px] text-muted">Connect an app such as Gmail, Google Drive, Notion or GitHub. What it can do shows up for this bot, and every use asks you first. (Anything that speaks MCP works.)</p>
          </div>
        ) : (
          conns.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-3 not-last:border-b not-last:border-rule">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{c.name}</p>
                <p className="truncate text-[12px] text-faint">
                  {c.status === "connected" ? `${c.tools.length} ${c.tools.length === 1 ? "ability" : "abilities"}` : c.status === "off" ? "Off" : c.status === "sign-in" ? "Needs you to sign in" : c.status}
                  {" · "}
                  {c.type === "stdio" ? c.command : c.url}
                </p>
              </div>
              {c.status === "sign-in" && (
                <button onClick={() => signIn(c.id)} className="btn-primary h-8 shrink-0 text-[13px]">
                  Sign in
                </button>
              )}
              <button onClick={() => remove(c.id, c.name)} className="shrink-0 text-[12px] text-faint hover:text-negative" aria-label={`Disconnect ${c.name}`}>
                Remove
              </button>
              <button role="switch" aria-checked={c.enabled} aria-label={`${c.name} ${c.enabled ? "on" : "off"}`} onClick={() => toggle(c.id, !c.enabled)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${c.enabled ? "bg-ink" : "bg-control"}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ground transition-[left] ${c.enabled ? "left-4.5" : "left-0.5"}`} />
              </button>
            </div>
          ))
        )}
        {adding ? (
          <form onSubmit={create} className="space-y-3 border-t border-rule px-4 py-4">
            <div className="flex gap-1">
              {(["http", "stdio"] as const).map((k) => (
                <button type="button" key={k} onClick={() => setKind(k)} className={`chip ${k === kind ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
                  {k === "http" ? "Web server" : "Local command"}
                </button>
              ))}
            </div>
            <label className="block text-[13px] text-muted">
              Name
              <input autoFocus value={name} onChange={(e) => (setName(e.target.value), setErr(""))} placeholder={kind === "http" ? "Google Drive" : "Notes vault"} className="field mt-1" />
            </label>
            {kind === "http" ? (
              <>
                <label className="block text-[13px] text-muted">
                  Server address
                  <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" className="field mt-1" />
                </label>
                <label className="block text-[13px] text-muted">
                  Headers, one per line (optional)
                  <textarea value={headers} onChange={(e) => setHeaders(e.target.value)} rows={2} placeholder={"Authorization: Bearer …"} className="field mt-1 h-auto resize-none py-2 font-mono text-[13px]" />
                </label>
              </>
            ) : (
              <>
                <p className="text-[12px] text-faint">A local command runs on this computer with your account and can do anything you can. Connect only programs you trust.</p>
                <label className="block text-[13px] text-muted">
                  Command
                  <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" className="field mt-1 font-mono text-[13px]" />
                </label>
                <label className="block text-[13px] text-muted">
                  Arguments, one per line
                  <textarea value={args} onChange={(e) => setArgs(e.target.value)} rows={3} placeholder={"-y\n@modelcontextprotocol/server-filesystem\nC:\\Users\\me\\Vault"} className="field mt-1 h-auto resize-none py-2 font-mono text-[13px]" />
                </label>
              </>
            )}
            {err && <p className="text-[13px] text-negative">{err}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => (setAdding(false), setErr(""))} className="btn-ghost">
                Cancel
              </button>
              <button disabled={busy || !name.trim() || (kind === "http" ? !url.trim() : !command.trim())} className="btn-primary">
                {busy ? "Connecting…" : "Connect"}
              </button>
            </div>
          </form>
        ) : (
          conns && (
            <div className="border-t border-rule px-4 py-2">
              <button onClick={() => setGallery(true)} className="btn-ghost -ml-3 h-8 text-[13px]">
                Add a connection
              </button>
              <button onClick={() => setAdding(true)} className="btn-ghost h-8 text-[13px] text-faint">
                Advanced
              </button>
            </div>
          )
        )}
      </div>
      {gallery && (
        <Connectors
          bot={bot}
          onClose={() => setGallery(false)}
          onAdded={(list, s) => {
            setConns(list as ConnInfo[]);
            setGallery(false);
            if (s) signIn(s.id);
          }}
        />
      )}
    </section>
  );
}

type KbItem = { name: string; size: number; addedAt: number; chunks: number };

/** The bot's permanent documents. Only the user adds or removes here (or the bot, through a tool, with approval). */
function Knowledge({ bot }: { bot: string }) {
  const [items, setItems] = useState<KbItem[] | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => setItems((await (await fetch(`/api/kb?bot=${bot}`)).json()).items), [bot]);
  useEffect(() => {
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [load]);

  const done = async (res: Response, what: string) => {
    setBusy("");
    const body = await res.json();
    if (!res.ok) return setErr(`${what}: ${body.error}`);
    setErr("");
    setItems(body.items);
  };
  const addFile = async (f: File) => {
    setBusy(f.name);
    const body = new FormData();
    body.append("file", f);
    await done(await fetch(`/api/kb?bot=${bot}`, { method: "POST", body }), f.name);
  };
  const addUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(url);
    await done(await fetch(`/api/kb?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }), url);
    setUrl("");
  };
  const remove = async (name: string) => {
    if (!confirm(`Remove "${name}" from this bot's knowledge for good?`)) return;
    await done(await fetch(`/api/kb?bot=${bot}&name=${encodeURIComponent(name)}`, { method: "DELETE" }), name);
  };

  return (
    <section>
      <Label plain="Documents it keeps for good" tech="Knowledge" />
      <div className="card">
        {items === null ? (
          <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
        ) : items.length === 0 ? (
          <div className="px-4 py-4">
            <p className="text-[14px]">Nothing kept yet.</p>
            <p className="mt-1 text-[13px] text-muted">Documents here stay word for word and the bot searches them for exact passages. Nothing is ever summarised or forgotten. The bot cannot change this folder; it can only ask to add to it.</p>
          </div>
        ) : (
          items.map((i) => (
            <div key={i.name} className="flex items-center gap-3 px-4 py-2.5 not-last:border-b not-last:border-rule">
              <a href={`/api/kb?bot=${bot}&name=${encodeURIComponent(i.name)}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[14px] hover:underline">
                {i.name}
              </a>
              <span className="shrink-0 text-[12px] text-faint">{i.chunks ? `${i.chunks} passage${i.chunks === 1 ? "" : "s"}` : "no text"} · {size(i.size)}</span>
              <button onClick={() => remove(i.name)} className="shrink-0 text-[12px] text-faint hover:text-negative" aria-label={`Remove ${i.name}`}>
                Remove
              </button>
            </div>
          ))
        )}
        <form onSubmit={addUrl} className="flex items-center gap-2 border-t border-rule px-4 py-2">
          <input ref={file} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && addFile(e.target.files[0])} />
          <button type="button" onClick={() => file.current?.click()} disabled={!!busy} className="btn-ghost -ml-3 h-8 shrink-0 text-[13px]">
            Add a file
          </button>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="or paste a web address" className="field h-8 min-w-0 flex-1 text-[13px]" aria-label="Web address to keep" />
          <button disabled={!url.trim() || !!busy} className="btn-secondary h-8 shrink-0">
            Keep
          </button>
        </form>
        {busy && <p className="px-4 pb-2 text-[12px] text-faint">Keeping {busy}…</p>}
        {err && <p className="px-4 pb-2 text-[12px] text-negative">{err}</p>}
      </div>
    </section>
  );
}

function Library({ bot }: { bot: string }) {
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [kind, setKind] = useState<keyof typeof KINDS>("All");
  useEffect(() => {
    const load = async () => setFiles((await (await fetch(`/api/files?bot=${bot}`)).json()).files);
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [bot]);
  const shown = (files ?? []).filter((f) => KINDS[kind](f.path));

  return (
    <div className="space-y-5 px-5 py-4">
      <Knowledge bot={bot} />
      <Label plain="Its files" tech="Workspace" className="-mb-3" />
      <div className="flex gap-1">
        {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`chip ${k === kind ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
            {k}
          </button>
        ))}
      </div>
      <div className="card mt-3">
        {files === null ? (
          <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
        ) : shown.length === 0 ? (
          <div className="px-4 py-4">
            <p className="text-[14px]">Nothing here yet.</p>
            <p className="mt-1 text-[13px] text-muted">Files the bot saves, and files you attach in the chat, show up here.</p>
          </div>
        ) : (
          shown.map((f) => (
            <a
              key={f.path}
              href={`/api/files?bot=${bot}&path=${encodeURIComponent(f.path)}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 px-4 py-2.5 not-last:border-b not-last:border-rule hover:bg-raised/60"
            >
              <span className="min-w-0 flex-1 truncate text-[14px]">{f.path}</span>
              <span className="shrink-0 text-[12px] text-faint">
                {size(f.size)} · {ago(f.mtime)}
              </span>
            </a>
          ))
        )}
      </div>
    </div>
  );
}
