import { isBrainFile, readBrain, writeBrain } from "@/server/brain";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ file: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const { file } = await params;
    if (!isBrainFile(file)) return new Response("Not found", { status: 404 });
    return Response.json({ text: readBrain(botOf(req), file) });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { file } = await params;
    if (!isBrainFile(file)) return new Response("Not found", { status: 404 });
    const { text } = (await req.json()) as { text: unknown };
    if (typeof text !== "string") return new Response("text must be a string", { status: 400 });
    writeBrain(botOf(req), file, text);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
