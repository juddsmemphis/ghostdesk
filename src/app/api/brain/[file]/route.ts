import { isBrainFile, readBrain, readTeam, TEAM_FILE, writeBrain, writeTeam } from "@/server/brain";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ file: string }> };

/** SOUL, MEMORY and ROUTINES belong to the bot in `?bot=`; TEAM.md is one file shared by every bot. */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const { file } = await params;
    if (file === TEAM_FILE) return Response.json({ text: readTeam() });
    if (!isBrainFile(file)) return new Response("Not found", { status: 404 });
    return Response.json({ text: readBrain(botOf(req), file) });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { file } = await params;
    if (!isBrainFile(file) && file !== TEAM_FILE) return new Response("Not found", { status: 404 });
    const { text } = (await req.json()) as { text: unknown };
    if (typeof text !== "string") return new Response("text must be a string", { status: 400 });
    if (file === TEAM_FILE) writeTeam(text);
    else writeBrain(botOf(req), file, text);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
