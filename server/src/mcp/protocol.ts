import { z } from "zod";

// The small part of the Model Context Protocol that CoreCRM needs: stateless Streamable HTTP with JSON answers.
// A client sends one JSON-RPC message per POST; there are no sessions, no server-initiated messages and no streams,
// so every request stands alone and any number of server instances can answer it.

export const supportedVersions = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

export type McpTool = {
  name: string;
  title?: string;
  description: string;
  /** JSON Schema of the arguments. */
  inputSchema: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  call: (args: Record<string, unknown>) => Promise<ToolResult>;
};

export type McpServerInfo = {
  name: string;
  version: string;
  instructions?: string;
};

type Json = Record<string, unknown>;
type Reply = { status: number; body?: unknown };

const messageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().max(100).optional(),
  params: z.unknown().optional(),
});

const error = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0" as const,
  id: id ?? null,
  error: { code, message },
});
const result = (id: unknown, value: unknown) => ({
  jsonrpc: "2.0" as const,
  id: id ?? null,
  result: value,
});

/** Answers one JSON-RPC request. Notifications and replies from the client need no answer. */
async function answer(
  message: z.infer<typeof messageSchema>,
  server: McpServerInfo,
  tools: readonly McpTool[],
): Promise<Json | null> {
  const { id, method, params } = message;
  if (method === undefined || id === undefined) return null;
  const input = (params ?? {}) as Json;
  switch (method) {
    case "initialize": {
      const asked =
        typeof input.protocolVersion === "string" ? input.protocolVersion : "";
      const version = (supportedVersions as readonly string[]).includes(asked)
        ? asked
        : supportedVersions[0];
      return result(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: server.name, version: server.version },
        ...(server.instructions ? { instructions: server.instructions } : {}),
      });
    }
    case "ping":
      return result(id, {});
    case "tools/list":
      return result(id, {
        tools: tools.map(({ call: _call, ...tool }) => tool),
      });
    case "tools/call": {
      const tool = tools.find((candidate) => candidate.name === input.name);
      if (!tool)
        return error(
          id,
          -32602,
          `Unknown tool: ${String(input.name).slice(0, 80)}`,
        );
      const args = input.arguments ?? {};
      if (typeof args !== "object" || args === null || Array.isArray(args))
        return error(id, -32602, "Tool arguments must be an object.");
      try {
        return result(id, await tool.call(args as Json));
      } catch {
        // What went wrong inside a tool is for the server's log, not for the caller.
        return result(id, {
          content: [{ type: "text", text: "The tool failed unexpectedly." }],
          isError: true,
        });
      }
    }
    default:
      return error(id, -32601, "Method not found.");
  }
}

/**
 * Handles one HTTP POST of the Streamable HTTP transport. Returns what to send back; the caller owns authentication
 * (a request that reaches here has already been allowed) and the HTTP plumbing.
 */
export async function handleMcpPost(
  body: unknown,
  headers: { accept?: string; protocolVersion?: string },
  server: McpServerInfo,
  tools: readonly McpTool[],
): Promise<Reply> {
  const accept = headers.accept ?? "";
  // The transport requires clients to say they can take either kind of answer.
  if (!/application\/json/i.test(accept) || !/text\/event-stream/i.test(accept))
    return {
      status: 406,
      body: error(
        null,
        -32000,
        "Send Accept: application/json, text/event-stream.",
      ),
    };
  if (
    headers.protocolVersion !== undefined &&
    !(supportedVersions as readonly string[]).includes(headers.protocolVersion)
  )
    return {
      status: 400,
      body: error(null, -32000, "Unsupported MCP-Protocol-Version."),
    };

  const batch = Array.isArray(body);
  const messages = batch ? body : [body];
  if (!messages.length || messages.length > 20)
    return {
      status: 400,
      body: error(null, -32600, "Send between 1 and 20 messages."),
    };
  const parsed = messages.map((message) => messageSchema.safeParse(message));
  if (parsed.some((message) => !message.success))
    return {
      status: 400,
      body: error(null, -32600, "Not a JSON-RPC 2.0 message."),
    };

  const answers: Json[] = [];
  for (const message of parsed)
    if (message.success) {
      const reply = await answer(message.data, server, tools);
      if (reply) answers.push(reply);
    }
  // Only notifications and replies: nothing to say back.
  if (!answers.length) return { status: 202 };
  return { status: 200, body: batch ? answers : answers[0] };
}
