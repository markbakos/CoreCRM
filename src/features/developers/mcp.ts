/** Where assistants connect, and the settings each kind of assistant needs. Pure text, so it is easy to check. */
export const mcpUrl = (origin: string) => `${origin}/mcp`;

export type AssistantSetup = { id: string; title: string; code: string };

/** Copy-paste settings for common assistants. `key` is the real key just made, or a placeholder. */
export function assistantSetups(origin: string, key: string): AssistantSetup[] {
  const url = mcpUrl(origin);
  const header = `Bearer ${key}`;
  return [
    {
      id: "claude-code",
      title: "Claude Code",
      code: `claude mcp add --transport http corecrm ${url} --header "Authorization: ${header}"`,
    },
    {
      id: "claude-desktop",
      title: "Claude Desktop (claude_desktop_config.json)",
      code: JSON.stringify(
        {
          mcpServers: {
            corecrm: {
              command: "npx",
              args: [
                "-y",
                "mcp-remote",
                url,
                "--header",
                "Authorization:${CRM_AUTH}",
              ],
              env: { CRM_AUTH: header },
            },
          },
        },
        null,
        2,
      ),
    },
    {
      id: "cursor",
      title: "Cursor (.cursor/mcp.json)",
      code: JSON.stringify(
        {
          mcpServers: { corecrm: { url, headers: { Authorization: header } } },
        },
        null,
        2,
      ),
    },
    {
      id: "other",
      title: "Any other assistant",
      code: `Server address: ${url}\nTransport: Streamable HTTP\nHeader: Authorization: ${header}`,
    },
  ];
}

export type McpCheck = { tools: number; resources: number; prompts: number };

/** Connects the way an assistant does and counts what this key is offered. */
export async function checkConnection(
  origin: string,
  key: string,
  signal?: AbortSignal,
): Promise<McpCheck> {
  let id = 0;
  const call = async (method: string, params: object = {}) => {
    const response = await fetch(mcpUrl(origin), {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key.trim()}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    });
    if (response.status === 401)
      throw new Error(
        "The server did not accept this key. Check it was copied whole and has not been revoked or expired.",
      );
    const reply = (await response.json().catch(() => null)) as {
      result?: Record<string, unknown[]>;
      error?: { message: string };
    } | null;
    if (!response.ok || !reply?.result)
      throw new Error(
        reply?.error?.message ?? `The server answered ${response.status}.`,
      );
    return reply.result;
  };
  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "corecrm-settings", version: "1" },
  });
  const tools = (await call("tools/list")).tools ?? [];
  const resources = (await call("resources/list")).resources ?? [];
  const prompts = (await call("prompts/list")).prompts ?? [];
  return {
    tools: tools.length,
    resources: resources.length,
    prompts: prompts.length,
  };
}
