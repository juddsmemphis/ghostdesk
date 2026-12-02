"use client";

import { useEffect, useState } from "react";
import type { PublicEntry } from "@/server/vault";
import { useEscape } from "./useEscape";

const LOGIN = [
  { key: "username", label: "Username or email", type: "text" },
  { key: "password", label: "Password", type: "password" },
];
const CONTACT = [
  { key: "name", label: "Full name", type: "text" },
  { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "address", label: "Address", type: "text" },
];

/** Logins and contact details the bots can fill into their browsers by name. Values are typed once and never shown again. */
export function VaultDialog({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const [entries, setEntries] = useState<PublicEntry[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<"login" | "contact">("login");
  const [label, setLabel] = useState("");
  const [site, setSite] = useState("");
  const [hint, setHint] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");

  const load = () => fetch("/api/vault").then((r) => r.json()).then((d) => setEntries(d.entries));
  useEffect(() => void load(), []);

  const reset = () => (setAdding(false), setLabel(""), setSite(""), setHint(""), setFields({}), setErr(""));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/vault", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, label, site, hint, fields }) });
    const body = await res.json();
    if (!res.ok) return setErr(body.error);
    setEntries(body.entries);
    reset();
  };
  const remove = async (id: string) => {
    const body = await (await fetch(`/api/vault?id=${id}`, { method: "DELETE" })).json();
    setEntries(body.entries);
  };

  const spec = kind === "login" ? LOGIN : CONTACT;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-card bg-surface p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-[20px] font-semibold">Vault</h2>
        <p className="mt-1 text-[14px] text-muted">
          Logins and contact details your bots can type into a page by name. The bot only ever sees the name; the values stay encrypted on this machine, and every use asks you first.
        </p>

        <div className="card">
          {entries === null ? (
            <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
          ) : entries.length === 0 ? (
            <p className="px-4 py-4 text-[14px] text-muted">Nothing saved yet.</p>
          ) : (
            entries.map((e) => (
              <div key={e.id} className="flex items-center gap-3 px-4 py-3 not-last:border-b not-last:border-rule">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{e.label}</p>
                  <p className="truncate text-[12px] text-faint">
                    {e.kind === "login" ? `Login${e.site ? ` for ${e.site}` : ""}` : "Contact details"} · {e.fields.join(", ")}
                    {e.hint && ` · ${e.hint}`}
                  </p>
                </div>
                <button onClick={() => remove(e.id)} className="btn-ghost h-8 text-[13px]">
                  Remove
                </button>
              </div>
            ))
          )}
        </div>

        {adding ? (
          <form onSubmit={submit} className="mt-4 space-y-3">
            <div className="flex gap-1">
              {(["login", "contact"] as const).map((k) => (
                <button type="button" key={k} onClick={() => (setKind(k), setFields({}))} className={`chip ${k === kind ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
                  {k === "login" ? "Login" : "Contact details"}
                </button>
              ))}
            </div>
            <label className="block text-[13px] text-muted">
              Name
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={kind === "login" ? "GitHub" : "Me"} className="field mt-1" autoFocus />
            </label>
            {kind === "login" && (
              <label className="block text-[13px] text-muted">
                Site it belongs to
                <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="github.com" required className="field mt-1" />
              </label>
            )}
            {spec.map((f) => (
              <label key={f.key} className="block text-[13px] text-muted">
                {f.label}
                <input type={f.type} value={fields[f.key] ?? ""} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })} autoComplete="off" className="field mt-1" />
              </label>
            ))}
            <label className="block text-[13px] text-muted">
              Hint for the bots (optional)
              <input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="Use this for anything to do with code" className="field mt-1" />
            </label>
            {err && <p className="text-[13px] text-negative">{err}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={reset} className="btn-ghost">
                Cancel
              </button>
              <button className="btn-primary">Save</button>
            </div>
          </form>
        ) : (
          <div className="mt-4 flex items-center justify-between">
            <button onClick={() => setAdding(true)} className="btn-secondary">
              Add an entry
            </button>
            <button onClick={onClose} className="btn-ghost">
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
