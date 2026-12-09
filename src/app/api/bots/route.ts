import { createBot, listTemplates, slugify } from "@/server/brain";
import { fail } from "@/server/http";
import { botSummaries } from "@/server/summary";

export const dynamic = "force-dynamic";

export const GET = () => Response.json({ bots: botSummaries(), templates: listTemplates() });

/** Body: `{ name, template?, answers? }` (the id is made from the name; answers fill the Client template) or the older `{ id }`. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: unknown; id?: unknown; template?: unknown; answers?: Record<string, unknown> };
    const id = slugify(String(body.name ?? body.id ?? ""));
    if (!id) throw new Error("Give the bot a name");
    const text = (k: string) => (typeof body.answers?.[k] === "string" ? (body.answers[k] as string) : undefined);
    const answers = { client: typeof body.name === "string" ? body.name.trim() : undefined, business: text("business"), tribal: text("tribal"), scar: text("scar"), wildcard: text("wildcard") };
    createBot(id, typeof body.template === "string" ? body.template : undefined, answers);
    return Response.json({ id, bots: botSummaries() });
  } catch (e) {
    return fail(e);
  }
}
