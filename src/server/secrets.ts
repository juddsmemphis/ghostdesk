import { randomBytes } from "node:crypto";

/**
 * The secret box: a one-time code (texted, emailed, from an authenticator) the user types into the chat card, not
 * into the conversation. The value lives only in this process's memory: never in the database, the saved chat, the
 * logs or the model's context. The bot gets a handle (`secret:<id>`) it can use as a `fill` value in browse_web;
 * the value is typed in for it and scrubbed from whatever the page echoes back. It expires, and a restart clears it.
 * Like the Vault, this keeps the value out of the conversation, not out of code the bot runs inside its own computer.
 */
const WAIT_MS = 5 * 60_000; // how long the bot waits for the user to type it
const KEEP_MS = 10 * 60_000; // how long a typed secret stays usable (covers the time to approve the fill)

type Waiting = { bot: string; label: string; site?: string; done: (id: string | null) => void };
type Held = { bot: string; value: string; site?: string; until: number; tries: number; busy?: boolean };
const g = globalThis as unknown as { __ghostSecrets?: { waiting: Map<string, Waiting>; held: Map<string, Held> } };
const state = (g.__ghostSecrets ??= { waiting: new Map(), held: new Map() }); // survives hot reloads in dev
const key = (bot: string, callId: string) => `${bot}:${callId}`;

const sweep = () => {
  const now = Date.now();
  for (const [id, h] of state.held) if (h.until < now) state.held.delete(id);
};

/** The bot asks; resolves with a handle once the user submits, or null if they decline, give up, or the wait runs out. */
export function requestSecret(bot: string, callId: string, ask: { label: string; site?: string }, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    const k = key(bot, callId);
    const timer = setTimeout(() => finish(null), opts.waitMs ?? WAIT_MS);
    const finish = (id: string | null) => {
      clearTimeout(timer);
      state.waiting.delete(k);
      resolve(id);
    };
    state.waiting.set(k, { bot, label: ask.label, site: ask.site, done: finish });
    opts.signal?.addEventListener("abort", () => finish(null), { once: true });
  });
}

/** The user typed it. Returns false if nothing is waiting for it any more. */
export function submitSecret(bot: string, callId: string, value: string, keepMs = KEEP_MS): boolean {
  const w = state.waiting.get(key(bot, callId));
  if (!w) return false;
  sweep();
  const id = randomBytes(6).toString("hex");
  state.held.set(id, { bot, value, site: w.site, until: Date.now() + keepMs, tries: 0 });
  w.done(id);
  return true;
}

/** The user chose not to. */
export function declineSecret(bot: string, callId: string): boolean {
  const w = state.waiting.get(key(bot, callId));
  if (!w) return false;
  w.done(null);
  return true;
}

const REF = /^secret:([0-9a-f]{12})$/;
export const usesSecret = (actions?: { value?: string }[]) => !!actions?.some((a) => REF.test(a.value ?? ""));

/**
 * Replace `secret:<id>` fill values with the typed value. It only resolves for the bot it was typed for, and, if the bot
 * said which site it is for, only on that site. The caller reports the outcome with `settleSecrets`: a step that completes
 * uses the secret up; one that fails (a wrong selector, a page that did not load) leaves it for a retry, up to MAX_TRIES.
 */
export function resolveSecretRefs<A extends { type?: string; value?: string; sites?: string[] }>(bot: string, url: string, actions: A[]): { actions: A[]; values: string[]; used: string[] } {
  if (!usesSecret(actions)) return { actions, values: [], used: [] };
  sweep();
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  const values: string[] = [];
  const used: string[] = [];
  const out = actions.map((a) => {
    const m = REF.exec(a.value ?? "");
    if (!m) return a;
    if (a.type !== "fill") throw new Error("a secret can only be used in a fill action");
    const h = state.held.get(m[1]);
    if (!h || h.bot !== bot) throw new Error("that secret has expired or was already used; ask the user for a new one");
    if (h.busy && !used.includes(m[1])) throw new Error("that secret is being typed by another step right now; wait for it to finish");
    if (h.site && host !== h.site && !host.endsWith("." + h.site)) throw new Error("that secret is for " + h.site + ", not " + host);
    if (!used.includes(m[1])) used.push(m[1]);
    values.push(h.value);
    return { ...a, value: h.value, sites: [h.site ?? host] }; // with no site named, it is tied to the page the user approved, so a click that leaves it cannot carry the code along
  });
  for (const id of used) {
    const h = state.held.get(id)!;
    h.busy = true; // reserved until the step finishes, so two steps cannot type the same code at once
    h.site ??= host; // a code with no named site stays on the first page it was approved for, even across retries
  }
  return { actions: out, values, used };
}

const MAX_TRIES = 3;

/** After the browser step ran: forget the secrets it used if it completed, or count a failed try (and forget them after MAX_TRIES). */
export function settleSecrets(used: string[], completed: boolean) {
  for (const id of used) {
    const h = state.held.get(id);
    if (!h) continue;
    h.busy = false;
    if (completed || ++h.tries >= MAX_TRIES) state.held.delete(id);
  }
}

/** For tests: forget everything. */
export function clearSecrets() {
  state.waiting.clear();
  state.held.clear();
}
