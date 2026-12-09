import { isBrainFile, PROTOCOL_FILE, readBrain, readProtocol, readTeam, TEAM_FILE, writeBrain, writeProtocol, writeTeam } from "@/server/brain";
import { getSetting, setSetting } from "@/server/db";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ file: string }> };

/**
 * SOUL, MEMORY and ROUTINES belong to the bot in `?bot=`; TEAM.md and PROTOCOL.md are shared by every bot.
 * The protocol also carries `enabled`: whether this bot reads it (off lets you compare with and without).
 */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const { file } = await params;
    if (file === TEAM_FILE) return Response.json({ text: readTeam() });
    if (file === PROTOCOL_FILE) return Response.json({ text: readProtocol(), enabled: getSetting(`protocol:${botOf(req)}`) !== "off" });
    if (!isBrainFile(file)) return new Response("Not found", { status: 404 });
    return Response.json({ text: readBrain(botOf(req), file) });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { file } = await params;
    if (!isBrainFile(file) && file !== TEAM_FILE && file !== PROTOCOL_FILE) return new Response("Not found", { status: 404 });
    const { text, enabled } = (await req.json()) as { text?: unknown; enabled?: unknown };
    if (file === PROTOCOL_FILE && typeof enabled === "boolean") setSetting(`protocol:${botOf(req)}`, enabled ? "" : "off");
    else if (typeof text !== "string") return new Response("text must be a string", { status: 400 });
    if (typeof text === "string") {
      if (file === TEAM_FILE) writeTeam(text);
      else if (file === PROTOCOL_FILE) writeProtocol(text);
      else writeBrain(botOf(req), file, text);
    }
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
