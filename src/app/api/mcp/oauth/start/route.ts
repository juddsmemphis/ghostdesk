import { botOf, fail } from "@/server/http";
import { startSignIn } from "@/server/mcp";

export const dynamic = "force-dynamic";

/**
 * `?bot=&id=`: opened in a new window by the "Sign in" button. Finds the service's sign-in address and sends the
 * browser there; the service sends it back to /api/mcp/oauth/callback on this same address.
 */
export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new Error("id is required");
    const url = await startSignIn(botOf(req), id, `http://${req.headers.get("host") ?? new URL(req.url).host}`);
    return url ? Response.redirect(url, 302) : new Response("Already signed in. You can close this window.", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  } catch (e) {
    return fail(e);
  }
}
