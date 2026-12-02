import { watchBrain } from "@/server/brain";
import { botOf, fail } from "@/server/http";

export const dynamic = "force-dynamic";

/** Server-sent events: a `change` event with the file name whenever one of this bot's brain files changes on disk. */
export function GET(req: Request) {
  let bot: string;
  try {
    bot = botOf(req);
  } catch (e) {
    return fail(e);
  }
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(ctrl) {
      const send = (s: string) => ctrl.enqueue(enc.encode(s));
      const off = watchBrain((b, f) => (b === bot || b === "*") && send(`event: change\ndata: ${f}\n\n`));
      const beat = setInterval(() => send(": ping\n\n"), 25_000);
      req.signal.addEventListener("abort", () => (off(), clearInterval(beat), ctrl.close()));
      send(": ok\n\n");
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
}
