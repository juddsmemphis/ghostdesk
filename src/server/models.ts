import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createOllama } from "ollama-ai-provider-v2";
import { getSetting } from "./db";

/** `name` is what the menu shows; `tier` groups it (free, paid, or running on this computer); `label` keeps the technical form. */
export type ModelOption = { id: string; label: string; name: string; tier: "free" | "paid" | "local"; effort: string[] };

/** How hard a model thinks before it answers: a level, or just on/off for models with no levels. "" means the provider's own default. */
export const EFFORTS = ["low", "medium", "high", "on", "off"] as const;
export type Effort = (typeof EFFORTS)[number];
export const asEffort = (v: unknown): Effort | "" => (EFFORTS as readonly string[]).includes(v as string) ? (v as Effort) : "";

/** What OpenRouter lists for a model's reasoning (its models endpoint): the levels it accepts, if it names any. */
type ReasoningInfo = { supported_efforts?: string[] | null; mandatory?: boolean };

/** The choices to offer for one model: exactly the levels it lists (plus Off if it can be switched off), or On/Off when it names no levels; none when it cannot be changed. */
export function effortOptions(r: ReasoningInfo | undefined): string[] {
  if (!r || r.mandatory) return [];
  const list = r.supported_efforts;
  if (Array.isArray(list) && list.length) return [...(["low", "medium", "high"] as const).filter((l) => list.includes(l)), ...(list.includes("none") ? ["off"] : [])];
  return ["on", "off"];
}

/** The OpenRouter request option for a chosen effort; none when it is the default. */
export function reasoningOption(e: Effort | ""): { reasoning: { effort: "low" | "medium" | "high" | "none"; enabled?: boolean } } | undefined {
  if (!e) return undefined;
  if (e === "off") return { reasoning: { effort: "none" } };
  if (e === "on") return { reasoning: { enabled: true, effort: "medium" } };
  return { reasoning: { effort: e } };
}

/** "nvidia/nemotron-3-ultra-550b-a55b:free" becomes "Nemotron 3 Ultra"; "anthropic/claude-sonnet-4.5" becomes "Claude Sonnet 4.5". */
export function friendlyModelName(raw: string): string {
  const id = raw.replace(/^(openrouter|ollama):/, "");
  if (id === "openrouter/auto") return "Auto (picks for you)";
  if (id === "openrouter/free") return "Any free model (picks for you)";
  const words = id.split("/").pop()!.replace(/:free$/, "").split(/[-_]/).filter((w) => w && w.toLowerCase() !== "it" && !/^a?\d+(\.\d+)?b$/i.test(w) && !/^v?\d{8}$/.test(w));
  return words.map((w) => (/^\d/.test(w) ? w : /^(gpt|llm)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ") || id;
}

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

/** Embedding models for meaning-based search over Knowledge, free first; a near-free paid one if neither is offered. */
const EMBED_PREFERENCE = ["nvidia/nemotron-3.5-embed-8b:free", "nvidia/nemotron-3.5-embed-1b:free", "amazon/titan-embed-text-v2"];

type Catalog = { at: number; ids: Set<string> | null; reasoning: Map<string, ReasoningInfo> };
const g = globalThis as unknown as { __orCatalog?: Record<string, Catalog> };

/** The ids OpenRouter offers right now (cached for an hour; a failed fetch is remembered for five minutes); null when unknown. */
async function catalog(url: string): Promise<Set<string> | null> {
  const all = (g.__orCatalog ??= {});
  const c = all[url];
  if (c && c.reasoning instanceof Map && Date.now() - c.at < (c.ids ? 3_600_000 : 300_000)) return c.ids;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const { data } = (await res.json()) as { data: { id: string; supported_parameters?: string[]; reasoning?: ReasoningInfo }[] };
    all[url] = { at: Date.now(), ids: new Set(data.map((m) => m.id)), reasoning: new Map(data.filter((m) => m.reasoning || m.supported_parameters?.includes("reasoning")).map((m) => [m.id, m.reasoning ?? {}] as const)) };
  } catch {
    all[url] = { at: Date.now(), ids: null, reasoning: new Map() };
  }
  return all[url].ids;
}
export const openrouterCatalog = () => catalog("https://openrouter.ai/api/v1/models");
/** The choices a given OpenRouter model (by its bare id) offers right now; empty when unknown. */
export const offeredEffort = async (modelId: string) => effortOptions((await reasoningModels()).get(modelId));

/** What each OpenRouter model says about its reasoning (empty when the catalog is unreachable: then the control is simply not offered). */
const reasoningModels = async () => (await openrouterCatalog(), g.__orCatalog?.["https://openrouter.ai/api/v1/models"]?.reasoning ?? new Map<string, ReasoningInfo>());
const embeddingCatalog = () => catalog("https://openrouter.ai/api/v1/embeddings/models");

const firstOffered = async (prefs: string[], fallback: string, ids: Set<string> | null) => prefs.find((id) => !ids || ids.has(id)) ?? fallback;

export const bestFreeModel = async () => `openrouter:${await firstOffered(FREE_PREFERENCE, "openrouter/free", await openrouterCatalog())}`;
export const bestFreeMediaModel = async () => `openrouter:${await firstOffered(FREE_MEDIA_PREFERENCE, PAID_MEDIA_FALLBACK, await openrouterCatalog())}`;

/** The embedding model: EMBED_MODEL in .env (or "off"), else the best free one on OpenRouter when a key is set, else none. */
export async function embedModelId(): Promise<string> {
  const chosen = (process.env.EMBED_MODEL ?? getSetting("embed_model"))?.trim();
  if (chosen !== undefined && (chosen === "" || chosen.toLowerCase() === "off")) return "";
  if (chosen) return chosen;
  return openrouterKey() ? `openrouter:${await firstOffered(EMBED_PREFERENCE, EMBED_PREFERENCE[0], await embeddingCatalog())}` : "";
}

export function resolveEmbedding(id: string) {
  const i = id.indexOf(":");
  const [provider, name] = [id.slice(0, i), id.slice(i + 1)];
  if (provider === "openrouter") {
    if (!openrouterKey()) throw new Error("No OpenRouter key: add one in the setup card or .env");
    return createOpenRouter({ apiKey: openrouterKey() }).textEmbeddingModel(name);
  }
  if (provider === "ollama") return createOllama({ baseURL: `${ollamaUrl()}/api` }).textEmbeddingModel(name);
  throw new Error(`Unknown embedding model "${id}"`);
}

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
    const reasoning = await reasoningModels();
    const free = (await bestFreeModel()).replace(/^openrouter:/, "");
    const chosen = process.env.OPENROUTER_MODELS?.split(",").map((s) => s.trim()).filter(Boolean) ?? PAID_SUGGESTIONS;
    out.push({ id: `openrouter:${free}`, label: `OpenRouter · ${free} (free, default)`, name: friendlyModelName(free), tier: "free", effort: effortOptions(reasoning.get(free)) });
    for (const m of chosen) if (m !== free) out.push({ id: `openrouter:${m}`, label: `OpenRouter · ${m}`, name: friendlyModelName(m), tier: m.endsWith(":free") || m === "openrouter/free" ? "free" : "paid", effort: effortOptions(reasoning.get(m)) });
  }
  try {
    const res = await fetch(`${ollamaUrl()}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const { models } = (await res.json()) as { models: { name: string }[] };
    for (const m of models) out.push({ id: `ollama:${m.name}`, label: `Ollama · ${m.name}`, name: friendlyModelName(m.name), tier: "local", effort: [] });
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
