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
  if (host !== req.headers.get("host")) return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
