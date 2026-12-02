import { readBrain, writeBrain } from "@/server/brain";
import { fail, botOf } from "@/server/http";
import { setRoutinePaused } from "@/server/routines";
import { routineStatus } from "@/server/scheduler";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  try {
    return Response.json(routineStatus(botOf(req)));
  } catch (e) {
    return fail(e);
  }
}

/** Body `{ name, paused }`: flips the routine's `- Paused:` line in ROUTINES.md, which reschedules it at once. */
export async function PATCH(req: Request) {
  try {
    const bot = botOf(req);
    const { name, paused } = (await req.json()) as { name?: unknown; paused?: unknown };
    if (typeof name !== "string" || typeof paused !== "boolean") throw new Error("name and paused are required");
    const next = setRoutinePaused(readBrain(bot, "ROUTINES.md"), name, paused);
    if (next === null) return fail(new Error(`No routine "${name}"`), 404);
    writeBrain(bot, "ROUTINES.md", next);
    return Response.json(routineStatus(bot));
  } catch (e) {
    return fail(e);
  }
}
