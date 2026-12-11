import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

const PW = "a-long-enough-password";
const basic = (pw: string) => "Basic " + Buffer.from("me:" + pw).toString("base64");
const call = (host: string, init: { method?: string; auth?: string; origin?: string; path?: string; forwarded?: string; funnel?: boolean } = {}) => {
  const headers: Record<string, string> = { host };
  if (init.auth) headers.authorization = init.auth;
  if (init.origin) headers.origin = init.origin;
  if (init.forwarded) headers["x-forwarded-for"] = init.forwarded;
  if (init.funnel) headers["tailscale-funnel-request"] = "?1";
  return proxy(new NextRequest(`http://${host}${init.path ?? "/api/bots"}`, { method: init.method ?? "GET", headers })).status;
};

test("a phone host is refused unless it is listed, has a password set, and sends it", () => {
  process.env.REMOTE_HOST = "";
  process.env.ACCESS_PASSWORD = "";
  assert.equal(call("desk.tail1234.ts.net"), 403); // not listed: as before
  assert.equal(call("localhost:3000"), 200); // own machine unchanged

  process.env.REMOTE_HOST = "desk.tail1234.ts.net";
  assert.equal(call("desk.tail1234.ts.net"), 403); // listed but no password configured
  process.env.ACCESS_PASSWORD = "short";
  assert.equal(call("desk.tail1234.ts.net", { auth: basic("short") }), 403); // too short to count

  process.env.ACCESS_PASSWORD = PW;
  assert.equal(call("desk.tail1234.ts.net"), 401);
  assert.equal(call("desk.tail1234.ts.net", { auth: basic("wrong-wrong-wrong") }), 401);
  assert.equal(call("desk.tail1234.ts.net", { auth: basic(PW) }), 200);
  assert.equal(call("DESK.tail1234.ts.net", { auth: basic(PW) }), 200); // host names are not case sensitive
  assert.equal(call("other.example.com", { auth: basic(PW) }), 403); // a host that is not listed never gets in
});

test("a signed-in phone may write from its own page but not from another site; triggers stay open to their secret", () => {
  process.env.REMOTE_HOST = "desk.tail1234.ts.net";
  process.env.ACCESS_PASSWORD = PW;
  const auth = basic(PW);
  assert.equal(call("desk.tail1234.ts.net", { method: "POST", auth, origin: "https://desk.tail1234.ts.net" }), 200);
  assert.equal(call("desk.tail1234.ts.net", { method: "POST", auth, origin: "https://evil.example" }), 403);
  assert.equal(call("desk.tail1234.ts.net", { method: "POST", path: "/api/hooks/abc123" }), 200); // the trigger has its own secret
  assert.equal(call("desk.tail1234.ts.net", { method: "POST", path: "/api/chat" }), 401);
  // an Origin on the own machine must still be loopback and the same host
  assert.equal(call("localhost:3000", { method: "POST", origin: "http://desk.tail1234.ts.net" }), 403);
});

test("a front door that passes the client's own Host through cannot pass as this machine", () => {
  process.env.REMOTE_HOST = "desk.tail1234.ts.net";
  process.env.ACCESS_PASSWORD = PW;
  const tailnetPeer = "100.101.102.103";
  assert.equal(call("localhost:3000", { forwarded: tailnetPeer }), 403); // Host says localhost, the sender is someone else
  assert.equal(call("127.0.0.1:3000", { forwarded: "127.0.0.1, " + tailnetPeer }), 403); // a made-up first hop does not help
  assert.equal(call("localhost:3000", { forwarded: tailnetPeer, auth: basic(PW) }), 403); // even with the password: this is not a listed host
  assert.equal(call("localhost:3000", { forwarded: "127.0.0.1" }), 200);
  assert.equal(call("localhost:3000", { forwarded: "::1" }), 200);
  for (const odd of ["127.evil", "127.0.0.1.evil.com", "127.1.2.3.4", ",", "127.0.0.1,", "::ffff:7f00:1"]) assert.equal(call("localhost:3000", { forwarded: odd }), 403, odd); // look-alikes and empty hops are not local
  process.env.REMOTE_HOST = "";
  assert.equal(call("localhost:3000", { forwarded: tailnetPeer }), 403); // also when phone access is not set up at all
});

test("a public Funnel request is refused even with the password", () => {
  process.env.REMOTE_HOST = "desk.tail1234.ts.net";
  process.env.ACCESS_PASSWORD = PW;
  assert.equal(call("desk.tail1234.ts.net", { auth: basic(PW), funnel: true }), 403);
});
