import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createBot } from "./brain";
import { getSetting } from "./db";
import { addConnection, connectionStatus, finishSignIn, removeConnection, startSignIn } from "./mcp";
import { readAuth } from "./mcp-oauth";

/** A stand-in for a hosted MCP service that asks you to "Allow access": discovery, client registration, tokens, one tool. */
function fakeService() {
  const seen = { registered: 0, tokenRequests: 0, bearer: [] as string[] };
  const server = http.createServer(async (req, res) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const body = await new Promise<string>((ok) => {
      let s = "";
      req.on("data", (d) => (s += d)).on("end", () => ok(s));
    });
    const json = (code: number, v: unknown, h: Record<string, string> = {}) => (res.writeHead(code, { "Content-Type": "application/json", ...h }), res.end(JSON.stringify(v)));
    const url = new URL(req.url ?? "/", base);
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) return json(200, { resource: `${base}/mcp`, authorization_servers: [base] });
    if (url.pathname.startsWith("/.well-known/oauth-authorization-server"))
      return json(200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] });
    if (url.pathname === "/register") return (seen.registered++, json(201, { client_id: "client-1", ...JSON.parse(body) }));
    if (url.pathname === "/token") {
      seen.tokenRequests++;
      assert.match(body, /code=the-code/);
      return json(200, { access_token: "access-1", token_type: "Bearer", refresh_token: "refresh-1", expires_in: 3600 });
    }
    if (url.pathname === "/mcp") {
      const bearer = req.headers.authorization;
      if (bearer !== "Bearer access-1") return json(401, { error: "unauthorized" }, { "WWW-Authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
      seen.bearer.push(bearer);
      if (req.method !== "POST") return (res.writeHead(405), res.end()); // no server-to-client stream, as the spec allows
      const rpc = body ? JSON.parse(body) : {};
      if (rpc.method === "initialize") return json(200, { jsonrpc: "2.0", id: rpc.id, result: { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } } });
      if (rpc.method === "tools/list") return json(200, { jsonrpc: "2.0", id: rpc.id, result: { tools: [{ name: "ping", description: "Say pong", inputSchema: { type: "object", properties: {} } }] } });
      if (rpc.id !== undefined) return json(200, { jsonrpc: "2.0", id: rpc.id, error: { code: -32601, message: `Method not found: ${rpc.method}` } }); // e.g. the newer discovery call: the client falls back to initialize
      res.writeHead(202); // a notification
      return res.end();
    }
    res.writeHead(404).end();
  });
  return new Promise<{ base: string; seen: typeof seen; close: () => void }>((ok) => server.listen(0, "127.0.0.1", () => ok({ base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen, close: () => server.close() })));
}

test("a hosted connection signs in through the browser: register, allow, token, tools", async () => {
  const svc = await fakeService();
  try {
    createBot("signer");
    const c = addConnection("signer", { name: "Fake", type: "http", url: `${svc.base}/mcp`, oauth: true });
    // Not signed in yet: reported as such, without dialling the server.
    assert.equal((await connectionStatus("signer"))[0].status, "sign-in");

    const authUrl = new URL((await startSignIn("signer", c.id, "http://127.0.0.1:3000"))!);
    assert.equal(authUrl.origin + authUrl.pathname, `${svc.base}/authorize`);
    assert.equal(authUrl.searchParams.get("client_id"), "client-1"); // registered automatically
    assert.equal(authUrl.searchParams.get("redirect_uri"), "http://127.0.0.1:3000/api/mcp/oauth/callback");
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
    const state = authUrl.searchParams.get("state")!;
    assert.ok(state.length >= 16);
    assert.equal(svc.seen.registered, 1);

    // A callback with the wrong state, or none this desk started, is refused.
    await assert.rejects(finishSignIn("the-code", "forged"), /not started from this desk/);
    assert.equal((await connectionStatus("signer"))[0].status, "sign-in");

    // The real callback: tokens are stored, and the tool appears.
    assert.deepEqual(await finishSignIn("the-code", state), { bot: "signer", name: "Fake" });
    const [live] = await connectionStatus("signer");
    assert.equal(live.status, "connected");
    assert.deepEqual(live.tools, ["fake_ping"]);
    assert.ok(svc.seen.bearer.length > 0, "the access token is sent to the service");
    await assert.rejects(finishSignIn("the-code", state), /not started from this desk/); // a state works once

    // The tokens are kept encrypted, never in the clear in the database, and never shown by the API.
    const raw = getSetting(`mcpauth:${c.id}`)!;
    assert.ok(raw && !raw.includes("access-1") && !raw.includes("refresh-1"));
    assert.equal(readAuth(c.id).tokens?.access_token, "access-1");
    assert.ok(!JSON.stringify(live).includes("access-1"));

    // Removing the connection removes its sign-in.
    await removeConnection("signer", c.id);
    assert.deepEqual(readAuth(c.id), {});
  } finally {
    svc.close();
  }
});

test("a service that gives a client id by hand (no automatic registration) uses it, and keeps the secret away from the UI", async () => {
  createBot("preset");
  const c = addConnection("preset", { name: "Manual", type: "http", url: "http://127.0.0.1:9/mcp", oauth: true, clientId: "my-id", clientSecret: "my-secret" });
  assert.equal(readAuth(c.id).client?.client_id, "my-id");
  const [shown] = await connectionStatus("preset");
  assert.equal(shown.status, "sign-in");
  assert.ok(!JSON.stringify(shown).includes("my-secret"));
  await removeConnection("preset", c.id);
});
