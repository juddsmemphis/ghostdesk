import { createBot, listBots } from "@/server/brain";
import { fail } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = () => Response.json({ bots: listBots() });

export async function POST(req: Request) {
  try {
    const { id } = (await req.json()) as { id: string };
    createBot(String(id).trim().toLowerCase());
    return Response.json({ bots: listBots() });
  } catch (e) {
    return fail(e);
  }
}
