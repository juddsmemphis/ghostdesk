import { NextResponse, type NextRequest } from "next/server";

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const TRIGGER = /^\/api\/hooks\/[0-9a-f]+$/;

/**
 * GhostDesk has no login: it is your own machine's app. Two guards keep it that way.
 * 1. A request that arrives under a non-local Host (a tunnel such as cloudflared or ngrok, a reverse proxy) is refused,
 *    except a POST to a trigger address, which is what tunnels are for. So a tunnel exposes the triggers and nothing else.
 * 2. A browser write from another site carries an Origin header that is not this app; it is refused, so a page open in
 *    the same browser cannot drive the API. Tools without an Origin (curl, the Telegram bridge, routines) are unaffected.
 */
export function proxy(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  const path = req.nextUrl.pathname;
  if (!LOOPBACK.test(host)) {
    if (req.method === "POST" && TRIGGER.test(path)) return NextResponse.next();
    return NextResponse.json({ error: "GhostDesk only serves itself on its own machine; a tunnel may reach its trigger addresses only" }, { status: 403 });
  }
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return NextResponse.next();
  const origin = req.headers.get("origin");
  if (!origin) return NextResponse.next();
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {}
  if (originHost !== host || !LOOPBACK.test(originHost)) return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };
