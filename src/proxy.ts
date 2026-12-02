import { NextResponse, type NextRequest } from "next/server";

/**
 * The API has no login (it is your own machine), so a page open in the same browser must not be able to write to it.
 * Browsers attach an Origin header to cross-site writes; one that is not this app is refused. Tools without an
 * Origin (curl, the Telegram bridge, routines) are unaffected.
 */
export function proxy(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return NextResponse.next();
  const origin = req.headers.get("origin");
  if (!origin) return NextResponse.next();
  let host = "";
  try {
    host = new URL(origin).host;
  } catch {}
  // Must match the Host header and be a loopback name, so a DNS-rebinding page cannot pass as "same origin".
  if (host !== req.headers.get("host") || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
    return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
