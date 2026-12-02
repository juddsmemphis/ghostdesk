import { createBot, listTemplates, slugify } from "@/server/brain";
import { fail } from "@/server/http";
import { botSummaries } from "@/server/summary";

export const dynamic = "force-dynamic";

export const GET = () => Response.json({ bots: botSummaries(), templates: listTemplates() });

/** Body: `{ name, template? }` (the id is made from the name) or the older `{ id }`. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: unknown; id?: unknown; template?: unknown };
    const id = slugify(String(body.name ?? body.id ?? ""));
    if (!id) throw new Error("Give the bot a name");
    createBot(id, typeof body.template === "string" ? body.template : undefined);
    return Response.json({ id, bots: botSummaries() });
  } catch (e) {
    return fail(e);
  }
}
