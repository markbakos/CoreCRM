import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleMcpPost, type McpTool } from "./protocol.js";

// The official SDK's client is the judge of whether the hand-written server speaks the protocol correctly.
const tools: McpTool[] = [
  {
    name: "echo",
    description: "Returns what it is given.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
    annotations: { readOnlyHint: true },
    call: async (args) => ({
      content: [{ type: "text", text: `echo: ${String(args.text)}` }],
    }),
  },
  {
    name: "boom",
    description: "Always fails.",
    inputSchema: { type: "object", properties: {} },
    call: async () => {
      throw new Error("secret internal detail");
    },
  },
];
const info = { name: "corecrm-test", version: "0.0.0" };

const app = Fastify();
app.post("/mcp", async (request, reply) => {
  const out = await handleMcpPost(
    request.body,
    {
      accept: request.headers.accept,
      protocolVersion: request.headers["mcp-protocol-version"] as
        string | undefined,
    },
    info,
    { tools },
  );
  return reply.code(out.status).send(out.body);
});
app.get("/mcp", async (_request, reply) => reply.code(405).send());
let url = "";
beforeAll(async () => {
  url = `${await app.listen({ port: 0, host: "127.0.0.1" })}/mcp`;
});
afterAll(() => app.close());

describe("MCP over stateless Streamable HTTP", () => {
  it("is accepted by the official client: initialize, list tools, call a tool", async () => {
    const client = new Client({ name: "conformance", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    expect(client.getServerVersion()?.name).toBe("corecrm-test");
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual(["echo", "boom"]);
    expect(listed.tools[0]!.annotations?.readOnlyHint).toBe(true);
    const called = await client.callTool({
      name: "echo",
      arguments: { text: "hi" },
    });
    expect(called.content).toEqual([{ type: "text", text: "echo: hi" }]);
    await client.close();
  });

  it("never shows a tool's internal error to the caller", async () => {
    const client = new Client({ name: "conformance", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    const called = await client.callTool({ name: "boom", arguments: {} });
    expect(called.isError).toBe(true);
    expect(JSON.stringify(called)).not.toContain("secret internal detail");
    await client.close();
  });

  it("answers an unknown tool, an unknown method and a bad message with the right errors", async () => {
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify(body),
      });
    const unknownTool = await (
      await post({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "nope" },
      })
    ).json();
    expect(unknownTool.error.code).toBe(-32602);
    const unknownMethod = await (
      await post({ jsonrpc: "2.0", id: 2, method: "nope" })
    ).json();
    expect(unknownMethod.error.code).toBe(-32601);
    expect((await post({ hello: "world" })).status).toBe(400);
    expect((await post([])).status).toBe(400);
    expect(
      (
        await post(
          { jsonrpc: "2.0", id: 3, method: "ping" },
          { "mcp-protocol-version": "1999-01-01" },
        )
      ).status,
    ).toBe(400);
    // A notification has no answer.
    expect(
      (await post({ jsonrpc: "2.0", method: "notifications/initialized" }))
        .status,
    ).toBe(202);
    // A client that cannot take both kinds of answer is told so.
    const narrow = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "ping" }),
    });
    expect(narrow.status).toBe(406);
    // No sessions and no streams.
    expect((await fetch(url)).status).toBe(405);
  });

  it("negotiates the protocol version", async () => {
    const response = await (
      await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "x", version: "1" },
          },
        }),
      })
    ).json();
    expect(response.result.protocolVersion).toBe("2024-11-05");
    const unknown = await (
      await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2099-01-01" },
        }),
      })
    ).json();
    expect(unknown.result.protocolVersion).toBe("2025-11-25");
  });
});
