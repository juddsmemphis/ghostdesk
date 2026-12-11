import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

const PW = "a-long-enough-password";
const basic = (pw: string) => "Basic " + Buffer.from("me:" + pw).toString("base64");
const call = (host: string, init: { method?: string; auth?: string; origin?: string; path?: string } = {}) => {
  const headers: Record<string, string> = { host };
  if (init.auth) headers.authorization = init.auth;
  if (init.origin) headers.origin = init.origin;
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
