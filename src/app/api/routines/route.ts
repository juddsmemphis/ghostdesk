import { readBrain, writeBrain } from "@/server/brain";
import { fail, botOf } from "@/server/http";
import { addRoutine, removeRoutine, setRoutinePaused } from "@/server/routines";
import { routineStatus } from "@/server/scheduler";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  try {
    return Response.json(routineStatus(botOf(req)));
  } catch (e) {
    return fail(e);
  }
}

/** Body `{ name, cron, prompt, model? }` from the routine form: appends a section to ROUTINES.md. */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    const body = (await req.json()) as { name?: unknown; cron?: unknown; prompt?: unknown; model?: unknown };
    if (typeof body.name !== "string" || typeof body.cron !== "string" || typeof body.prompt !== "string") throw new Error("name, cron and prompt are required");
    const model = typeof body.model === "string" ? body.model : undefined;
    writeBrain(bot, "ROUTINES.md", addRoutine(readBrain(bot, "ROUTINES.md"), { name: body.name, cron: body.cron, prompt: body.prompt, model }));
    return Response.json(routineStatus(bot));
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

/** `?name=` removes that section from ROUTINES.md. */
export async function DELETE(req: Request) {
  try {
    const bot = botOf(req);
    const name = new URL(req.url).searchParams.get("name");
    if (!name) throw new Error("name is required");
    const next = removeRoutine(readBrain(bot, "ROUTINES.md"), name);
    if (next === null) return fail(new Error(`No routine "${name}"`), 404);
    writeBrain(bot, "ROUTINES.md", next);
    return Response.json(routineStatus(bot));
  } catch (e) {
    return fail(e);
  }
}
