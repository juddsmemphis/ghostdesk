import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createOllama } from "ollama-ai-provider-v2";
import { getSetting } from "./db";

export type ModelOption = { id: string; label: string };

/** From .env, or pasted into the setup card in the UI (stored in the local SQLite settings table). */
export const openrouterKey = () => process.env.OPENROUTER_API_KEY || getSetting("openrouter_key") || "";

const ollamaUrl = () => (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");

const OPENROUTER_DEFAULTS = [
  "anthropic/claude-sonnet-4.5",
  "openai/gpt-4o-mini",
  "google/gemini-2.5-flash",
  "meta-llama/llama-3.3-70b-instruct",
];

/** Ids look like "openrouter:<model>" or "ollama:<model>". Ollama models are whatever is pulled locally. */
export async function listModels(): Promise<ModelOption[]> {
  const out: ModelOption[] = [];
  if (openrouterKey()) {
    const ids = process.env.OPENROUTER_MODELS?.split(",").map((s) => s.trim()).filter(Boolean) ?? OPENROUTER_DEFAULTS;
    for (const m of ids) out.push({ id: `openrouter:${m}`, label: `OpenRouter · ${m}` });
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
