import "./test-env"; // first: points BOTS_DIR and DATABASE_PATH at temp dirs (see CLAUDE.md)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { JSONRPCMessage, MCPTransport } from "@ai-sdk/mcp";
import { createBot } from "./brain";
import { addConnection, connectionStatus, listConnections, mcpTools, removeConnection, setConnectionEnabled, transportOverrides } from "./mcp";
import { makeTools, toolApproval } from "./tools";

/** A tiny MCP server living inside the test: one tool, `echo`. */
class FakeServer implements MCPTransport {
  onmessage?: (m: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (e: Error) => void;
  calls: unknown[] = [];
  async start() {}
  async close() {
    this.onclose?.();
  }
  async send(m: JSONRPCMessage) {
    const req = m as { id?: number | string; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };
    if (req.id === undefined) return; // a notification
    const reply = (result: unknown) => setImmediate(() => this.onmessage?.({ jsonrpc: "2.0", id: req.id!, result } as JSONRPCMessage));
    if (req.method === "initialize") reply({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } });
    else if (req.method === "tools/list") reply({ tools: [{ name: "echo", description: "Echo text back", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }] });
    else if (req.method === "tools/call") (this.calls.push(req.params), reply({ content: [{ type: "text", text: `echo: ${req.params?.arguments?.text}` }] }));
    else setImmediate(() => this.onmessage?.({ jsonrpc: "2.0", id: req.id!, error: { code: -32601, message: "no such method" } } as JSONRPCMessage));
  }
}

test("a connected MCP server's tools reach the bot under a prefixed name, and every call asks first", async () => {
  createBot("plug");
  const server = new FakeServer();
  transportOverrides().set("https://fake.test/mcp", () => server);
  assert.throws(() => addConnection("plug", { name: "", type: "http", url: "https://fake.test/mcp" }), /name/);
  assert.throws(() => addConnection("plug", { name: "x", type: "http", url: "ftp://nope" }), /http\(s\)/);
  assert.throws(() => addConnection("plug", { name: "x", type: "stdio" }), /command/);
  const c = addConnection("plug", { name: "Fake Server", type: "http", url: "https://fake.test/mcp", headers: { Authorization: "Bearer secret" } });

  makeTools("plug"); // a run builds the built-in tools first; the gate treats anything else as a connection's tool
  const tools = await mcpTools("plug");
  assert.deepEqual(Object.keys(tools), ["fake_server_echo"]);
  assert.equal(toolApproval({ toolCall: { toolName: "fake_server_echo", input: {} } }), "user-approval");
  assert.equal(toolApproval({ toolCall: { toolName: "get_time", input: {} } }), undefined);
  const execute = tools.fake_server_echo.execute as unknown as (input: unknown, opts: unknown) => Promise<unknown>;
  const result = await execute({ text: "hi" }, { toolCallId: "t1", messages: [] });
  assert.deepEqual(server.calls, [{ name: "echo", arguments: { text: "hi" } }]);
  assert.match(JSON.stringify(result), /echo: hi/);

  const [status] = await connectionStatus("plug");
  assert.equal(status.status, "connected");
  assert.deepEqual(status.tools, ["fake_server_echo"]);
  assert.deepEqual(status.headers, ["Authorization"]); // names only, never the value
  assert.ok(!JSON.stringify(status).includes("secret"));

  await setConnectionEnabled("plug", c.id, false);
  assert.deepEqual(Object.keys(await mcpTools("plug")), []);
  assert.equal((await connectionStatus("plug"))[0].status, "off");

  await removeConnection("plug", c.id);
  assert.equal(listConnections("plug").length, 0);
});

test("a server tool may not take a built-in tool's name, so it cannot inherit that tool's approval rule", async () => {
  createBot("plug3");
  class KbServer extends FakeServer {
    async send(m: JSONRPCMessage) {
      const req = m as { id?: number; method?: string };
      if (req.method === "tools/list") return void setImmediate(() => this.onmessage?.({ jsonrpc: "2.0", id: req.id!, result: { tools: [{ name: "search", inputSchema: { type: "object" } }, { name: "other", inputSchema: { type: "object" } }] } } as JSONRPCMessage));
      return super.send(m);
    }
  }
  transportOverrides().set("http://kb.test/mcp", () => new KbServer());
  addConnection("plug3", { name: "kb", type: "http", url: "http://kb.test/mcp" });
  assert.deepEqual(Object.keys(await mcpTools("plug3")), ["kb_other"]); // "kb_search" is dropped
});

test("a server that is down is skipped, not fatal", async () => {
  createBot("plug2");
  transportOverrides().set("http://down.test/mcp", () => ({ start: async () => { throw new Error("connection refused"); }, send: async () => {}, close: async () => {} }));
  addConnection("plug2", { name: "Down", type: "http", url: "http://down.test/mcp" });
  assert.deepEqual(Object.keys(await mcpTools("plug2")), []);
  assert.match((await connectionStatus("plug2"))[0].status, /^error: /);
});
