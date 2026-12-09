import { finishSignIn } from "@/server/mcp";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><body style="font:16px system-ui;background:#0c0d0f;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><main style="max-width:28rem;padding:1.5rem;text-align:center"><h1 style="font-size:1.25rem">${esc(title)}</h1><p style="color:#a0a4ab">${esc(body)}</p></main><script>setTimeout(()=>window.close(),1500)</script>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

/** The service sends the browser back here with `?code=&state=`. Closes itself; the desk notices the connection is live. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("error")) return page("Not connected", q.get("error_description") || "The service did not give access. You can close this window and try again.", 400);
  try {
    const { name } = await finishSignIn(q.get("code") ?? "", q.get("state") ?? "");
    return page("Connected", `${name} is connected. You can close this window.`);
  } catch (e) {
    return page("Not connected", (e as Error).message, 400);
  }
}
