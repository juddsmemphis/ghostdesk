import { botOf, fail } from "@/server/http";
import { addConnection, connectionStatus, type NewConnection, removeConnection, setConnectionEnabled } from "@/server/mcp";

export const dynamic = "force-dynamic";

/** `?bot=`: this bot's connections with live status and tool names (header values never included). */
export async function GET(req: Request) {
  try {
    return Response.json({ connections: await connectionStatus(botOf(req)) });
  } catch (e) {
    return fail(e);
  }
}

/** `{ name, type: "http" | "sse" | "stdio", url?, headers?, oauth?, clientId?, clientSecret?, command?, args?, env? }` */
export async function POST(req: Request) {
  try {
    const bot = botOf(req);
    addConnection(bot, (await req.json()) as NewConnection);
    return Response.json({ connections: await connectionStatus(bot) });
  } catch (e) {
    return fail(e);
  }
}

/** `{ id, enabled }` */
export async function PATCH(req: Request) {
  try {
    const bot = botOf(req);
    const { id, enabled } = (await req.json()) as { id?: unknown; enabled?: unknown };
    if (typeof id !== "string" || typeof enabled !== "boolean") throw new Error("id and enabled are required");
    await setConnectionEnabled(bot, id, enabled);
    return Response.json({ connections: await connectionStatus(bot) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const bot = botOf(req);
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new Error("id is required");
    await removeConnection(bot, id);
    return Response.json({ connections: await connectionStatus(bot) });
  } catch (e) {
    return fail(e);
  }
}
