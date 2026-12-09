import { streamText, type LanguageModel } from "ai";
import { getSetting } from "./db";
import { openrouterKey, resolveModel } from "./models";

/**
 * Pictures, recordings and videos kept in Knowledge are turned into text once, by a model that can see and hear:
 * VISION_MODEL in .env, else Gemini Flash Lite through OpenRouter when a key is set (one of the few that take all three). The original is always kept; the
 * text is what gets indexed and quoted. Without such a model the item is kept with no text.
 */
export const MEDIA_MAX = 20 * 1024 * 1024;
export type MediaKind = "image" | "audio" | "video";
export const MEDIA_TYPES: Record<string, [MediaKind, string]> = {
  ".png": ["image", "image/png"], ".jpg": ["image", "image/jpeg"], ".jpeg": ["image", "image/jpeg"], ".gif": ["image", "image/gif"], ".webp": ["image", "image/webp"],
  ".mp3": ["audio", "audio/mpeg"], ".wav": ["audio", "audio/wav"], ".m4a": ["audio", "audio/mp4"], ".ogg": ["audio", "audio/ogg"],
  ".mp4": ["video", "video/mp4"], ".mov": ["video", "video/quicktime"], ".webm": ["video", "video/webm"],
};

export const mediaModelId = () => {
  const chosen = (process.env.VISION_MODEL ?? getSetting("vision_model"))?.trim();
  if (chosen !== undefined && (chosen === "" || chosen.toLowerCase() === "off")) return ""; // set but empty, or "off": keep media without sending it anywhere
  return chosen || (openrouterKey() ? "openrouter:google/gemini-3.1-flash-lite" : "");
};

const PROMPTS: Record<MediaKind, string> = {
  image: "Describe this picture in detail. Then, under the heading 'Text in the picture', write every piece of text visible in it, word for word.",
  audio: "Transcribe this recording word for word, in its original language. If there are several speakers, label them.",
  video: "Describe what happens in this video, scene by scene with rough times. Then, under the heading 'Transcript', write everything that is said or shown as text, word for word.",
};

export async function describeMedia(kind: MediaKind, data: Buffer, mediaType: string, model?: LanguageModel): Promise<string> {
  const id = mediaModelId();
  if (!model && !id) return "";
  if (data.length > MEDIA_MAX) throw new Error("over 20 MB, too large to send to the model");
  let failure: unknown;
  const result = streamText({
    model: model ?? resolveModel(id),
    messages: [{ role: "user", content: [{ type: "text", text: PROMPTS[kind] }, { type: "file", data, mediaType }] }],
    onError: ({ error }) => (failure = error),
    abortSignal: AbortSignal.timeout(120_000),
  });
  try {
    return (await result.text).trim();
  } catch (e) {
    const err = failure ?? e;
    throw err instanceof Error ? err : new Error(String(err));
  }
}
