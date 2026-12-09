import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createOllama } from "ollama-ai-provider-v2";
import { getSetting } from "./db";

export type ModelOption = { id: string; label: string };

/** From .env, or pasted into the setup card in the UI (stored in the local SQLite settings table). */
export const openrouterKey = () => process.env.OPENROUTER_API_KEY || getSetting("openrouter_key") || "";

const ollamaUrl = () => (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");

/**
 * Free models on OpenRouter, best first: all of these reason and call tools. The first one still on offer is the
 * default for any bot that has no model of its own. "openrouter/free" (a random free model) is the last resort.
 */
const FREE_PREFERENCE = [
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "meta/muse-ember-1.1:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-26b-a4b-it:free",
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "recursive/flint-v1.1:free",
];
/** Free models that take pictures, recordings and video, best first; a cheap paid one if none is offered. */
const FREE_MEDIA_PREFERENCE = ["meta/muse-ember-1.1:free", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"];
const PAID_MEDIA_FALLBACK = "google/gemini-3.1-flash-lite";

const PAID_SUGGESTIONS = ["openrouter/auto", "anthropic/claude-sonnet-4.5", "openai/gpt-4.1", "google/gemini-3.1-flash-lite"];

const g = globalThis as unknown as { __orCatalog?: { at: number; ids: Set<string> | null } };

/** The ids OpenRouter offers right now (cached for an hour; a failed fetch is remembered for five minutes); null when unknown. */
export async function openrouterCatalog(): Promise<Set<string> | null> {
  const c = g.__orCatalog;
  if (c && Date.now() - c.at < (c.ids ? 3_600_000 : 300_000)) return c.ids;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(4000) });
    const { data } = (await res.json()) as { data: { id: string }[] };
    g.__orCatalog = { at: Date.now(), ids: new Set(data.map((m) => m.id)) };
  } catch {
    g.__orCatalog = { at: Date.now(), ids: null };
  }
  return g.__orCatalog.ids;
}

const firstOffered = async (prefs: string[], fallback: string) => {
  const ids = await openrouterCatalog();
  return prefs.find((id) => !ids || ids.has(id)) ?? fallback;
};

export const bestFreeModel = async () => `openrouter:${await firstOffered(FREE_PREFERENCE, "openrouter/free")}`;
export const bestFreeMediaModel = async () => `openrouter:${await firstOffered(FREE_MEDIA_PREFERENCE, PAID_MEDIA_FALLBACK)}`;

/** The model a bot uses when nothing was chosen for it: DEFAULT_MODEL in .env, else the best free OpenRouter model, else the first Ollama model. */
export async function defaultModelId(): Promise<string> {
  if (process.env.DEFAULT_MODEL) return process.env.DEFAULT_MODEL;
  if (openrouterKey()) return bestFreeModel();
  return (await listModels())[0]?.id ?? "";
}

/** Ids look like "openrouter:<model>" or "ollama:<model>". The default comes first. Ollama models are whatever is pulled locally. */
export async function listModels(): Promise<ModelOption[]> {
  const out: ModelOption[] = [];
  if (openrouterKey()) {
    const free = (await bestFreeModel()).replace(/^openrouter:/, "");
    const chosen = process.env.OPENROUTER_MODELS?.split(",").map((s) => s.trim()).filter(Boolean) ?? PAID_SUGGESTIONS;
    out.push({ id: `openrouter:${free}`, label: `OpenRouter · ${free} (free, default)` });
    for (const m of chosen) if (m !== free) out.push({ id: `openrouter:${m}`, label: `OpenRouter · ${m}` });
  }
  try {
    const res = await fetch(`${ollamaUrl()}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const { models } = (await res.json()) as { models: { name: string }[] };
    for (const m of models) out.push({ id: `ollama:${m.name}`, label: `Ollama · ${m.name}` });
  } catch {
    // Ollama not running: just no local models in the list.
  }
  return out;
}

export function resolveModel(id: string) {
  const i = id.indexOf(":");
  const [provider, name] = [id.slice(0, i), id.slice(i + 1)];
  if (provider === "openrouter") {
    if (!openrouterKey()) throw new Error("No OpenRouter key: add one in the setup card or .env");
    return createOpenRouter({ apiKey: openrouterKey() }).chat(name);
  }
  if (provider === "ollama") return createOllama({ baseURL: `${ollamaUrl()}/api` })(name);
  throw new Error(`Unknown model "${id}"`);
}
