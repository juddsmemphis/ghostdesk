"use client";

import { useState } from "react";
import { CONNECTORS, M365, UNAVAILABLE, type Connector } from "@/server/connectors";

type Body = Record<string, unknown>;

/** The connector gallery: one tile per service. Tapping adds it; "Allow access" tiles open the service's own sign-in window. */
export function Connectors({ bot, onAdded, onClose }: { bot: string; onAdded: (conns: unknown[], signIn?: { id: string }) => void; onClose: () => void }) {
  const [open, setOpen] = useState<Connector | null>(null);
  const [secret, setSecret] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [work, setWork] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (body: Body, signIn = false) => {
    setBusy(true), setErr("");
    const res = await fetch(`/api/mcp?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setErr(data.error);
    const made = (data.connections as { id: string; name: string }[]).find((c) => c.name === body.name);
    onAdded(data.connections, signIn && made ? { id: made.id } : undefined);
  };

  const connect = (c: Connector) => {
    if (c.how === "signin") return add({ name: c.name, type: "http", url: c.url, oauth: true }, true);
    if (c.how === "none") return add({ name: c.name, type: "http", url: c.url });
    setOpen(c);
  };
  const submit = (c: Connector, e: React.FormEvent) => {
    e.preventDefault();
    if (c.how === "token") return add({ name: c.name, type: "http", url: c.url, headers: { [c.token!.header]: c.token!.prefix + secret.trim() } });
    if (c.how === "google") return add({ name: c.name, type: "http", url: c.url, oauth: true, clientId: clientId.trim(), clientSecret: clientSecret.trim() }, true);
    return add({ name: c.name, type: "stdio", command: M365.command, args: [...M365.args, ...(work ? [M365.orgFlag] : [])] });
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-label="Add a connection">
      <div className="card max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-medium">{open ? open.name : "Connect a service"}</h2>
            <p className="mt-0.5 text-[13px] text-muted">{open ? open.blurb : "Pick one. It stays off limits until you allow it, and every use asks you first."}</p>
          </div>
          <button onClick={onClose} className="btn-ghost h-8 text-[13px]">
            Close
          </button>
        </div>

        {!open ? (
          <>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {CONNECTORS.map((c) => (
                <button key={c.id} disabled={busy} onClick={() => connect(c)} className="rounded-lg border border-rule p-3 text-left hover:bg-raised disabled:opacity-60">
                  <span className="block text-[14px] font-medium">{c.name}</span>
                  <span className="block text-[12px] text-muted">{c.blurb}</span>
                  <span className="mt-1 block text-[11px] text-faint">{c.fee}</span>
                </button>
              ))}
              <button onClick={() => setOpen({ id: "custom", name: "Something else", blurb: "Any server that speaks MCP.", how: "none", fee: "", docs: "" })} className="rounded-lg border border-dashed border-rule p-3 text-left hover:bg-raised">
                <span className="block text-[14px] font-medium">Something else</span>
                <span className="block text-[12px] text-muted">Paste a server address yourself.</span>
              </button>
            </div>
            {err && <p className="mt-3 text-[13px] text-negative">{err}</p>}
            <details className="mt-4 text-[12px] text-faint">
              <summary className="cursor-pointer">Not here, and why</summary>
              <ul className="mt-2 space-y-1">
                {UNAVAILABLE.map((u) => (
                  <li key={u.name}>
                    <span className="text-muted">{u.name}:</span> {u.why}
                  </li>
                ))}
              </ul>
            </details>
          </>
        ) : open.id === "custom" ? (
          <CustomForm bot={bot} onAdded={onAdded} onBack={() => setOpen(null)} />
        ) : (
          <form onSubmit={(e) => submit(open, e)} className="mt-4 space-y-3">
            {open.note && <p className="text-[13px] text-muted">{open.note}</p>}
            {open.how === "token" && open.token && (
              <>
                <p className="text-[13px] text-muted">
                  Make a {open.token.label} here:{" "}
                  <a className="underline" href={open.token.link} target="_blank" rel="noreferrer">
                    {open.token.where}
                  </a>
                  . Paste it below. It is saved on this computer only and sent only to GitHub.
                </p>
                <input autoFocus type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={open.token.label} className="field" />
              </>
            )}
            {open.how === "google" && (
              <>
                <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted">
                  <li>
                    In{" "}
                    <a className="underline" href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noreferrer">
                      Google Cloud, Create OAuth client
                    </a>{" "}
                    (a free project is fine), choose "Web application".
                  </li>
                  <li>
                    Add this redirect address: <code className="font-mono text-[12px]">{typeof window === "undefined" ? "" : `${window.location.origin}/api/mcp/oauth/callback`}</code>
                  </li>
                  <li>
                    Turn on the {open.scopes} MCP API for the project, and add yourself as a test user.
                  </li>
                  <li>Paste the client ID and secret below. Google shows a "not verified" warning for your own project; that is expected, and sign-in lasts 7 days before you tap Sign in again.</li>
                </ol>
                <input autoFocus value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Client ID" className="field" />
                <input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder="Client secret" className="field" />
              </>
            )}
            {open.how === "microsoft" && (
              <>
                <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted">
                  <li>
                    Run this once in a terminal and sign in with Microsoft: <code className="font-mono text-[12px]">{M365.login}</code>
                  </li>
                  <li>Then tap Connect. It runs a small helper on this computer (it needs Node 20 or newer).</li>
                </ol>
                <label className="flex items-center gap-2 text-[13px] text-muted">
                  <input type="checkbox" checked={work} onChange={(e) => setWork(e.target.checked)} /> This is a work or school account (adds Teams and SharePoint; your admin may need to allow it)
                </label>
              </>
            )}
            {err && <p className="text-[13px] text-negative">{err}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => (setOpen(null), setErr(""))} className="btn-ghost">
                Back
              </button>
              <button disabled={busy || (open.how === "token" && !secret.trim()) || (open.how === "google" && (!clientId.trim() || !clientSecret.trim()))} className="btn-primary">
                {busy ? "Connecting…" : "Connect"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function CustomForm({ bot, onAdded, onBack }: { bot: string; onAdded: (c: unknown[], s?: { id: string }) => void; onBack: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [oauth, setOauth] = useState(true);
  const [err, setErr] = useState("");
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/mcp?bot=${bot}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, type: "http", url, oauth }) });
    const data = await res.json();
    if (!res.ok) return setErr(data.error);
    const made = (data.connections as { id: string; name: string }[]).find((c) => c.name === name);
    onAdded(data.connections, oauth && made ? { id: made.id } : undefined);
  };
  return (
    <form onSubmit={go} className="mt-4 space-y-3">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="field" />
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" className="field" />
      <label className="flex items-center gap-2 text-[13px] text-muted">
        <input type="checkbox" checked={oauth} onChange={(e) => setOauth(e.target.checked)} /> It asks me to sign in (opens the service's own sign-in window)
      </label>
      {err && <p className="text-[13px] text-negative">{err}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onBack} className="btn-ghost">
          Back
        </button>
        <button disabled={!name.trim() || !url.trim()} className="btn-primary">
          Connect
        </button>
      </div>
    </form>
  );
}
