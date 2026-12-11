import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOOP_IP = /^(127(\.\d{1,3}){3}|::1|\[::1\]|::ffff:127(\.\d{1,3}){3})(:\d+)?$/;
const TRIGGER = /^\/api\/hooks\/[0-9a-f]+$/;

/**
 * GhostDesk has no login: it is your own machine's app. Two guards keep it that way.
 * 1. A request that arrives under a non-local Host (a tunnel such as cloudflared or ngrok, a reverse proxy) is refused,
 *    except a POST to a trigger address, which is what tunnels are for. So a tunnel exposes the triggers and nothing else.
 * 2. A browser write from another site carries an Origin header that is not this app; it is refused, so a page open in
 *    the same browser cannot drive the API. Tools without an Origin (curl, the Telegram bridge, routines) are unaffected.
 * 3. Phone access (optional): a hostname listed in REMOTE_HOST (the name a private front door such as Tailscale Serve gives this
 *    machine) may reach the whole app, but only with ACCESS_PASSWORD (12+ characters) sent as HTTP Basic auth. Without both, it is refused as in 1.
 */
const remoteHosts = () => (process.env.REMOTE_HOST ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
/** On this machine: a loopback Host AND no forwarding header naming another address. A front door such as Tailscale Serve can pass the client's own "Host: localhost" through, but it always adds the client's real address. */
const onThisMachine = (req: NextRequest, host: string) => {
  const xff = req.headers.get("x-forwarded-for");
  if (xff === null) return LOOPBACK.test(host);
  const hops = xff.split(",").map((s) => s.trim());
  return LOOPBACK.test(host) && hops.every((ip) => LOOP_IP.test(ip)); // an empty hop is not a local one
};

const digest = (v: string) => createHash("sha256").update(v).digest();

/** The password the phone sent, compared in constant time; the user name is ignored. */
function passwordOk(req: NextRequest) {
  const want = process.env.ACCESS_PASSWORD ?? "";
  const auth = req.headers.get("authorization") ?? "";
  if (want.length < 12 || !auth.startsWith("Basic ")) return false;
  const given = Buffer.from(auth.slice(6), "base64").toString().replace(/^[^:]*:/, "");
  return timingSafeEqual(digest(given), digest(want));
}

export function proxy(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase();
  const path = req.nextUrl.pathname;
  const local = onThisMachine(req, host);
  const remote = !local && remoteHosts().includes(host);
  if (!local) {
    if (req.method === "POST" && TRIGGER.test(path)) return NextResponse.next();
    if (remote) {
      if (req.headers.has("tailscale-funnel-request")) return NextResponse.json({ error: "Phone access is private: a public (Funnel) address is refused" }, { status: 403 });
      if ((process.env.ACCESS_PASSWORD ?? "").length < 12) return NextResponse.json({ error: "Phone access needs an ACCESS_PASSWORD of at least 12 characters in .env" }, { status: 403 });
      if (!passwordOk(req)) return new NextResponse("Sign in", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="GhostDesk"' } });
    } else return NextResponse.json({ error: "GhostDesk only serves itself on its own machine; a tunnel may reach its trigger addresses only" }, { status: 403 });
  }
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return NextResponse.next();
  const origin = req.headers.get("origin");
  if (!origin) return NextResponse.next();
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {}
  if (originHost.toLowerCase() !== host || (!remote && !LOOPBACK.test(originHost))) return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };
