"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Kind, PublicEntry } from "@/server/vault";
import { toImportRows } from "@/server/vault-import";
import { useEscape } from "./useEscape";

type Spec = { key: string; label: string; type?: string; half?: boolean; placeholder?: string };
const SPECS: Record<Kind, Spec[]> = {
  login: [
    { key: "username", label: "Username or email", placeholder: "name@example.com" },
    { key: "password", label: "Password", type: "password" },
  ],
  card: [
    { key: "number", label: "Card number" },
    { key: "expiry", label: "Expiry", placeholder: "MM / YY", half: true },
    { key: "cvc", label: "Security code", type: "password", half: true },
    { key: "name", label: "Name on card (optional)", half: true },
  ],
  contact: [
    { key: "name", label: "Full name" },
    { key: "address", label: "Address" },
    { key: "address2", label: "Address line 2" },
    { key: "city", label: "City", half: true },
    { key: "state", label: "State or region", half: true },
    { key: "country", label: "Country", half: true },
    { key: "zip", label: "ZIP or postal code", half: true },
    { key: "phone", label: "Phone", type: "tel", half: true },
    { key: "email", label: "Email address", type: "email", half: true },
  ],
};
const TITLE: Record<Kind, string> = { login: "login", card: "card", contact: "contact info" };
const KIND_LABEL: Record<Kind, string> = { login: "Login", card: "Card", contact: "Contact info" };

type Form = { id?: string; kind: Kind; label: string; sites: string; hint: string; bots: string[] | "all"; fields: Record<string, string>; saved: string[] };

/** The Vault: logins, cards and contact details the bots can fill into pages by name. Values are typed once and never shown again. */
export function VaultDialog({ onClose, bot, bots }: { onClose: () => void; bot: string; bots: string[] }) {
  const [entries, setEntries] = useState<PublicEntry[] | null>(null);
  const [tab, setTab] = useState<"all" | Kind>("all");
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [importing, setImporting] = useState(false);
  const [err, setErr] = useState("");
  useEscape(() => (form || importing ? (setForm(null), setImporting(false)) : onClose()));

  const load = () => fetch("/api/vault").then((r) => r.json()).then((d) => setEntries(d.entries));
  useEffect(() => void load(), []);

  const shown = useMemo(() => (entries ?? []).filter((e) => (tab === "all" || e.kind === tab) && (!q || `${e.label} ${e.sites.join(" ")}`.toLowerCase().includes(q.toLowerCase()))), [entries, tab, q]);
  const count = (k: Kind) => (entries ?? []).filter((e) => e.kind === k).length;

  const open = (kind: Kind, e?: PublicEntry) => {
    setMenu(false), setErr("");
    setForm({ id: e?.id, kind, label: e?.label ?? "", sites: e?.sites.join(", ") ?? "", hint: e?.hint ?? "", bots: e ? e.bots : [bot], fields: {}, saved: e?.fields ?? [] });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const body = { id: form.id, kind: form.kind, label: form.label, sites: form.sites.split(/[,\s]+/).filter(Boolean), hint: form.hint, bots: form.bots, fields: form.fields };
    const res = await fetch("/api/vault", { method: form.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) return setErr(data.error);
    setEntries(data.entries), setForm(null);
  };
  const remove = async (id: string) => {
    if (!confirm("Remove this entry? Bots lose access to it right away.")) return;
    setEntries((await (await fetch(`/api/vault?id=${id}`, { method: "DELETE" })).json()).entries);
    setForm(null);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <div className="max-h-full w-full max-w-xl overflow-y-auto rounded-card bg-surface p-6" onClick={(e) => e.stopPropagation()}>
        {importing ? (
          <ImportPane bot={bot} bots={bots} onDone={(list) => (setEntries(list), setImporting(false))} onCancel={() => setImporting(false)} />
        ) : form ? (
          <EntryForm form={form} setForm={setForm} bots={bots} err={err} onSubmit={save} onCancel={() => setForm(null)} onRemove={form.id ? () => remove(form.id!) : undefined} />
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[20px] font-semibold">Vault</h2>
              <button onClick={onClose} className="btn-ghost h-8 text-[13px]">
                Close
              </button>
            </div>
            <p className="mt-1 text-[14px] text-muted">Logins, cards and contact details your bots can type into a page by name. A bot only sees the name, never the value, and only uses entries you allowed it. Every use asks you first.</p>

            <div className="mt-4 flex flex-wrap items-center gap-1">
              <button onClick={() => setTab("all")} className={`chip ${tab === "all" ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
                All {entries?.length ?? ""}
              </button>
              <button onClick={() => setTab("login")} className={`chip ${tab === "login" ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
                Logins {count("login") || ""}
              </button>
              <div className="relative">
                <button onClick={() => setMore(!more)} className={`chip ${tab === "card" || tab === "contact" ? "bg-raised text-ink" : "text-faint hover:text-muted"}`}>
                  More ▾
                </button>
                {more && (
                  <div className="absolute left-0 z-10 mt-1 w-40 rounded-lg border border-rule bg-surface p-1 shadow-lg">
                    {(["card", "contact"] as const).map((k) => (
                      <button key={k} onClick={() => (setTab(k), setMore(false))} className="block w-full rounded px-3 py-1.5 text-left text-[13px] hover:bg-raised">
                        {k === "card" ? "Cards" : "Contact info"} {count(k) || ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="ml-auto flex items-center gap-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Vault" aria-label="Search Vault" className="field h-8 w-36 text-[13px]" />
                <div className="relative">
                  <button onClick={() => setMenu(!menu)} className="btn-primary h-8 text-[13px]">
                    New item ▾
                  </button>
                  {menu && (
                    <div className="absolute right-0 z-10 mt-1 w-44 rounded-lg border border-rule bg-surface p-1 shadow-lg">
                      {(["login", "card", "contact"] as const).map((k) => (
                        <button key={k} onClick={() => open(k)} className="block w-full rounded px-3 py-1.5 text-left text-[13px] hover:bg-raised">
                          {KIND_LABEL[k]}
                        </button>
                      ))}
                      <button onClick={() => (setMenu(false), setImporting(true))} className="mt-1 block w-full rounded border-t border-rule px-3 py-1.5 text-left text-[13px] hover:bg-raised">
                        Import
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="card mt-3">
              {entries === null ? (
                <p className="px-4 py-3 text-[13px] text-faint">Loading…</p>
              ) : shown.length === 0 ? (
                <p className="px-4 py-4 text-[14px] text-muted">{entries.length === 0 ? "Nothing saved yet. Use New item to add a login, or Import to bring them from your password manager." : "No matches."}</p>
              ) : (
                shown.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 px-4 py-3 not-last:border-b not-last:border-rule">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{e.label}</p>
                      <p className="truncate text-[12px] text-faint">
                        {KIND_LABEL[e.kind]}
                        {e.sites.length ? ` · ${e.sites.join(", ")}` : ""} · {e.bots === "all" ? "all bots" : e.bots.length ? e.bots.join(", ") : "no bot yet"}
                      </p>
                    </div>
                    <button onClick={() => open(e.kind, e)} className="btn-ghost h-8 text-[13px]">
                      Manage
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function BotAccess({ bots, value, onChange }: { bots: string[]; value: string[] | "all"; onChange: (v: string[] | "all") => void }) {
  const list = value === "all" ? bots : value;
  return (
    <fieldset className="text-[13px] text-muted">
      <legend>Which bots can use this</legend>
      <div className="mt-1 flex flex-wrap gap-2">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={value === "all"} onChange={(e) => onChange(e.target.checked ? "all" : [])} /> All bots
        </label>
        {value !== "all" &&
          bots.map((b) => (
            <label key={b} className="flex items-center gap-1.5">
              <input type="checkbox" checked={list.includes(b)} onChange={(e) => onChange(e.target.checked ? [...list, b] : list.filter((x) => x !== b))} /> {b}
            </label>
          ))}
      </div>
      <p className="mt-1 text-[12px] text-faint">{value !== "all" && list.length === 0 ? "No bot can use this yet." : "A bot not listed can't see it or use it."}</p>
    </fieldset>
  );
}

function EntryForm({ form, setForm, bots, err, onSubmit, onCancel, onRemove }: { form: Form; setForm: (f: Form) => void; bots: string[]; err: string; onSubmit: (e: React.FormEvent) => void; onCancel: () => void; onRemove?: () => void }) {
  const spec = SPECS[form.kind];
  const editing = !!form.id;
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <h2 className="text-[18px] font-semibold">{editing ? `Manage ${form.label}` : `New ${TITLE[form.kind]}`}</h2>
      {form.kind === "card" && <p className="rounded-lg bg-raised px-3 py-2 text-[12px] text-muted">Card details are yours to enter and yours to protect. They stay encrypted on this computer, are only typed into the sites you list, and every use asks you first. Use a card you are comfortable letting a bot use, such as one with a low limit.</p>}
      <label className="block text-[13px] text-muted">
        {form.kind === "card" ? "Nickname" : form.kind === "contact" ? "Name this entry" : "Name"}
        <input autoFocus value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={form.kind === "login" ? "GitHub" : form.kind === "card" ? "Travel" : "Me"} className="field mt-1" />
      </label>
      {form.kind !== "contact" && (
        <label className="block text-[13px] text-muted">
          {form.kind === "card" ? "Sites it may be used on" : "Website"} <span className="text-faint">(separate several with commas)</span>
          <input value={form.sites} onChange={(e) => setForm({ ...form, sites: e.target.value })} placeholder="example.com" className="field mt-1" />
        </label>
      )}
      <div className="grid grid-cols-2 gap-3">
        {spec.map((f) => (
          <label key={f.key} className={`block text-[13px] text-muted ${f.half ? "" : "col-span-2"}`}>
            {f.label}
            <input
              type={f.type ?? "text"}
              value={form.fields[f.key] ?? ""}
              onChange={(e) => setForm({ ...form, fields: { ...form.fields, [f.key]: e.target.value } })}
              placeholder={editing && form.saved.includes(f.key) ? "Saved (leave blank to keep)" : f.placeholder}
              autoComplete="off"
              className="field mt-1"
            />
          </label>
        ))}
      </div>
      {form.kind === "login" && <p className="text-[12px] text-faint">You can't view this password after you save it.</p>}
      <label className="block text-[13px] text-muted">
        Hints (optional)
        <input value={form.hint} onChange={(e) => setForm({ ...form, hint: e.target.value })} className="field mt-1" />
        <span className="text-[12px] text-faint">Tell the bot when to use this entry</span>
      </label>
      <BotAccess bots={bots} value={form.bots} onChange={(b) => setForm({ ...form, bots: b })} />
      {err && <p className="text-[13px] text-negative">{err}</p>}
      <div className="flex items-center justify-between gap-2 pt-1">
        <span>
          {onRemove && (
            <button type="button" onClick={onRemove} className="btn-ghost text-negative">
              Remove
            </button>
          )}
        </span>
        <span className="flex gap-2">
          <button type="button" onClick={onCancel} className="btn-ghost">
            Cancel
          </button>
          <button className="btn-primary">{editing ? "Save changes" : `Save ${TITLE[form.kind]}`}</button>
        </span>
      </div>
    </form>
  );
}

function ImportPane({ bot, bots, onDone, onCancel }: { bot: string; bots: string[]; onDone: (e: PublicEntry[]) => void; onCancel: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ReturnType<typeof toImportRows> | null>(null);
  const [who, setWho] = useState<string[] | "all">([bot]);
  const [msg, setMsg] = useState("");
  const read = async (f?: File) => {
    if (!f) return;
    const parsed = toImportRows(await f.text()); // read here, in the browser: the file itself is never uploaded
    setRows(parsed);
    setMsg(parsed.length ? "" : "No logins found in that file. Export as CSV from your password manager and try again.");
  };
  const go = async () => {
    const res = await fetch("/api/vault", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ import: rows, bots: who }) });
    const d = await res.json();
    if (!res.ok) return setMsg(d.error);
    alert(`Added ${d.added}. Skipped ${d.skipped} (duplicates, or cards, which need a site and are added by hand).`);
    onDone(d.entries);
  };
  const logins = rows?.filter((r) => r.kind === "login").length ?? 0;
  return (
    <div className="space-y-3">
      <h2 className="text-[18px] font-semibold">Import from CSV</h2>
      <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
        <li>Import logins from a CSV file exported by 1Password, Chrome, Edge, Safari, Apple Passwords, Firefox, Bitwarden, or LastPass</li>
        <li>The file is read in your browser and never uploaded</li>
        <li>You can't view passwords after you import them</li>
        <li>Delete the CSV afterwards: it holds every password in plain text</li>
      </ul>
      <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      {rows && rows.length > 0 && (
        <>
          <p className="text-[13px]">
            Found {logins} login{logins === 1 ? "" : "s"}
            {rows.length - logins > 0 ? ` and ${rows.length - logins} card${rows.length - logins === 1 ? "" : "s"} (cards are skipped; add them by hand)` : ""}.
          </p>
          <BotAccess bots={bots} value={who} onChange={setWho} />
        </>
      )}
      {msg && <p className="text-[13px] text-negative">{msg}</p>}
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="btn-ghost">
          Cancel
        </button>
        {rows && rows.length > 0 ? (
          <button onClick={go} className="btn-primary">
            Import {logins}
          </button>
        ) : (
          <button onClick={() => file.current?.click()} className="btn-primary">
            Choose CSV file
          </button>
        )}
      </div>
    </div>
  );
}
