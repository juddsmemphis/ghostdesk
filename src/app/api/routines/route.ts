import { fail, botOf } from "@/server/http";
import { routineStatus } from "@/server/scheduler";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  try {
    return Response.json(routineStatus(botOf(req)));
  } catch (e) {
    return fail(e);
  }
}
