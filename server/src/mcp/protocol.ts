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

export type McpResource = {
  uri: string;
  name: string;
  title?: string;
  description: string;
  mimeType: string;
};
export type McpResourceTemplate = {
  uriTemplate: string;
  name: string;
  title?: string;
  description: string;
  mimeType: string;
};
export type McpPrompt = {
  name: string;
  title: string;
  description: string;
  arguments?: { name: string; description: string; required: boolean }[];
  /** Turns the caller's arguments into the messages a person would send. Throws McpFailure for bad arguments. */
  render: (
    args: Record<string, string>,
  ) => { role: "user"; content: { type: "text"; text: string } }[];
};

/** What this server offers besides its identity. Anything left out is not advertised. */
export type McpFeatures = {
  tools: readonly McpTool[];
  resources?: {
    items: readonly McpResource[];
    templates: readonly McpResourceTemplate[];
    /** Reads one resource; throws McpFailure(-32002) when it does not exist or cannot be read. */
    read: (
      uri: string,
    ) => Promise<{ uri: string; mimeType: string; text: string }>;
  };
  prompts?: readonly McpPrompt[];
};

/** A failure to report to the client as a JSON-RPC error with this code. */
export class McpFailure extends Error {
  constructor(
    public readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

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
  features: McpFeatures,
): Promise<Json | null> {
  const { tools, resources, prompts } = features;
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
        capabilities: {
          tools: { listChanged: false },
          ...(resources
            ? { resources: { subscribe: false, listChanged: false } }
            : {}),
          ...(prompts?.length ? { prompts: { listChanged: false } } : {}),
        },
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
    case "resources/list":
      if (!resources) return error(id, -32601, "Method not found.");
      return result(id, { resources: resources.items });
    case "resources/templates/list":
      if (!resources) return error(id, -32601, "Method not found.");
      return result(id, { resourceTemplates: resources.templates });
    case "resources/read": {
      if (!resources) return error(id, -32601, "Method not found.");
      if (typeof input.uri !== "string" || input.uri.length > 300)
        return error(id, -32602, "Send the uri of a resource.");
      try {
        return result(id, { contents: [await resources.read(input.uri)] });
      } catch (failure) {
        if (failure instanceof McpFailure)
          return error(id, failure.code, failure.message);
        return error(id, -32603, "The resource could not be read.");
      }
    }
    case "prompts/list":
      if (!prompts?.length) return error(id, -32601, "Method not found.");
      return result(id, {
        prompts: prompts.map(({ render: _render, ...prompt }) => prompt),
      });
    case "prompts/get": {
      const prompt = prompts?.find(
        (candidate) => candidate.name === input.name,
      );
      if (!prompt) return error(id, -32602, "Unknown prompt.");
      const given = input.arguments ?? {};
      if (typeof given !== "object" || given === null || Array.isArray(given))
        return error(id, -32602, "Prompt arguments must be an object.");
      const args: Record<string, string> = {};
      for (const [name, value] of Object.entries(given))
        if (typeof value === "string") args[name] = value;
      try {
        return result(id, {
          description: prompt.description,
          messages: prompt.render(args),
        });
      } catch (failure) {
        if (failure instanceof McpFailure)
          return error(id, failure.code, failure.message);
        return error(id, -32603, "The prompt could not be made.");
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
  features: McpFeatures,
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
      const reply = await answer(message.data, server, features);
      if (reply) answers.push(reply);
    }
  // Only notifications and replies: nothing to say back.
  if (!answers.length) return { status: 202 };
  return { status: 200, body: batch ? answers : answers[0] };
}
