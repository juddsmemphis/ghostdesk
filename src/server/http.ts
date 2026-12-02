import { DEFAULT_BOT, requireBot } from "./brain";

/** The bot an API request is about: `?bot=<id>`, default "default". Throws for unknown or invalid ids. */
export const botOf = (req: Request) => requireBot(new URL(req.url).searchParams.get("bot") || DEFAULT_BOT);

export const fail = (e: unknown, status = 400) => Response.json({ error: (e as Error).message }, { status });
