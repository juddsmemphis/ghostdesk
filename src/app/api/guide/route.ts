import { guideSteps } from "@/server/guide";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";

/** `?bot=`: which first-run steps this bot has already done. */
export async function GET(req: Request) {
  try {
    return Response.json({ steps: guideSteps(botOf(req)) });
  } catch (e) {
    return fail(e);
  }
}
