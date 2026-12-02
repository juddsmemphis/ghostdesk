import { DEFAULT_BOT } from "@/server/brain";
import * as computer from "@/server/computer";

export const dynamic = "force-dynamic";

const botId = (req: Request) => computer.checkId(new URL(req.url).searchParams.get("bot") || DEFAULT_BOT);

export async function GET(req: Request) {
  try {
    return Response.json(await computer.status(botId(req)));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}

const actions = { start: computer.start, stop: computer.stop, snapshot: computer.snapshot, rewind: computer.rewind } as const;

export async function POST(req: Request) {
  try {
    const { action } = (await req.json()) as { action: keyof typeof actions };
    if (!Object.hasOwn(actions, action)) return Response.json({ error: "Unknown action" }, { status: 400 });
    await actions[action](botId(req));
    return Response.json(await computer.status(botId(req)));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
