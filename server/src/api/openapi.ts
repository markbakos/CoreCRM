import { z, type ZodType } from "zod";
import { publicRoutes, allScopes, type PublicRoute } from "./registry.js";

// The OpenAPI document and the docs page are built from the registry, so they always describe what the server does.

const schemaOf = (schema: ZodType, io: "input" | "output") =>
  z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Record<
    string,
    unknown
  >;

const errorSchema = {
  type: "object",
  properties: { error: { type: "string" }, message: { type: "string" } },
  required: ["error", "message"],
};
const errorResponses: Record<string, string> = {
  "400": "The request is not valid; the message says what to fix.",
  "401": "The API key is missing, not valid, expired or revoked.",
  "403": "The key does not have the scope this route needs.",
  "404": "Not found, or not part of the public API.",
  "409": "The record changed since the version you sent; read it again.",
  "422": "The Idempotency-Key was used for a different request.",
  "429": "Too many requests for this key; wait for Retry-After seconds.",
};

/** The path as OpenAPI writes it, relative to the /api/v1 server. */
const openApiPath = (route: PublicRoute) =>
  route.path.replace("/api", "").replace(/:(\w+)/g, "{$1}");

function queryParameters(schema: ZodType) {
  if (!(schema instanceof z.ZodObject)) return [];
  return Object.entries(schema.shape as Record<string, ZodType>).map(
    ([name, field]) => ({
      name,
      in: "query",
      required: !field.safeParse(undefined).success,
      schema: schemaOf(field, "input"),
      ...(field.description ? { description: field.description } : {}),
    }),
  );
}

export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of publicRoutes()) {
    const parameters = [
      {
        name: "workspaceId",
        in: "path",
        required: true,
        description: "The workspace the key belongs to",
        schema: { type: "string", format: "uuid" },
      },
      ...Object.entries(route.params ?? {}).map(([name, description]) => ({
        name,
        in: "path",
        required: true,
        description,
        schema: { type: "string" },
      })),
      ...(route.query ? queryParameters(route.query) : []),
      ...(route.method !== "GET" && !route.safe
        ? [
            {
              name: "Idempotency-Key",
              in: "header",
              required: false,
              description:
                "Send the same value when retrying, so the change is made once (kept for 24 hours)",
              schema: { type: "string", maxLength: 200 },
            },
          ]
        : []),
    ];
    const status = String(route.status ?? 200);
    paths[openApiPath(route)] ??= {};
    paths[openApiPath(route)]![route.method.toLowerCase()] = {
      operationId: route.id.replace(/\./g, "_"),
      tags: [route.id.split(".")[0]],
      summary: route.summary,
      description: [
        route.anyKey
          ? "Any valid key may call this."
          : `Needs the scope ${[route.scope, ...(route.alsoRequires ?? [])].join(", ")}${route.scopeFor ? " (for the kind of record asked about)" : ""}.`,
        route.merge
          ? "Send only the fields that change. Send `If-Match` with the record's ETag, or `expectedVersion`, to fail with 409 instead of overwriting a newer change."
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      parameters,
      ...(route.body
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: schemaOf(route.body, "input"),
                  ...(route.example !== undefined
                    ? { example: route.example }
                    : {}),
                },
              },
            },
          }
        : {}),
      responses: {
        [status]:
          status === "204"
            ? { description: "Done" }
            : {
                description: "Success",
                headers: { ETag: { schema: { type: "string" } } },
                content: {
                  "application/json": {
                    schema: schemaOf(route.response, "output"),
                  },
                },
              },
        ...Object.fromEntries(
          Object.entries(errorResponses).map(([code, description]) => [
            code,
            {
              description,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          ]),
        ),
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "CoreCRM API",
      version: "1-preview",
      description:
        "Read and change the data of one workspace with an API key. The API is a preview: new fields and routes may appear, and breaking changes will come with notice. Make keys in Settings, API keys, and send them as `Authorization: Bearer <key>`.",
    },
    servers: [{ url: "/api/v1" }],
    security: [{ bearerKey: [] }],
    tags: [...new Set(publicRoutes().map((r) => r.id.split(".")[0]!))].map(
      (name) => ({ name }),
    ),
    paths,
    components: {
      securitySchemes: {
        bearerKey: {
          type: "http",
          scheme: "bearer",
          description: `An API key starting crm_live_. Scopes: ${allScopes.join(", ")}.`,
        },
      },
      schemas: { Error: errorSchema },
    },
  };
}

const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

/** A readable reference page with no scripts and nothing loaded from elsewhere. */
export function renderDocs(origin: string) {
  const spec = buildOpenApi();
  const groups = new Map<string, PublicRoute[]>();
  for (const route of publicRoutes()) {
    const group = route.id.split(".")[0]!;
    groups.set(group, [...(groups.get(group) ?? []), route]);
  }
  const body = [...groups].map(([group, routes]) => {
    const items = routes.map((route) => {
      const doc = (spec.paths[openApiPath(route)] as Record<string, any>)[
        route.method.toLowerCase()
      ];
      const needs = route.anyKey
        ? "any key"
        : [route.scope, ...(route.alsoRequires ?? [])].join(" + ");
      const params = (
        doc.parameters as {
          name: string;
          in: string;
          required: boolean;
          description?: string;
        }[]
      )
        .filter((p) => p.name !== "workspaceId" && p.name !== "Idempotency-Key")
        .map(
          (p) =>
            `<li><code>${escape(p.name)}</code> (${p.in}${p.required ? ", required" : ""}) ${escape(p.description ?? "")}</li>`,
        )
        .join("");
      const sample =
        route.example !== undefined ? JSON.stringify(route.example) : undefined;
      const url = `${origin}/api/v1${openApiPath(route).replace("{workspaceId}", "WORKSPACE_ID")}`;
      const curl = `curl -X ${route.method} '${url}' \\\n  -H 'Authorization: Bearer $CRM_KEY'${sample ? ` \\\n  -H 'Content-Type: application/json' \\\n  -d '${sample}'` : ""}`;
      return `<section id="${route.id}"><h3><span class="m ${route.kind}">${route.method}</span> <code>${escape(openApiPath(route))}</code></h3>
<p>${escape(route.summary)}</p><p class="n">Needs: <code>${escape(needs)}</code></p>${params ? `<ul>${params}</ul>` : ""}
<pre>${escape(curl)}</pre></section>`;
    });
    return `<h2 id="${group}">${escape(group)}</h2>${items.join("")}`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CoreCRM API</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:0 auto;padding:1.5rem;color:#1f2328}
code,pre{font-family:ui-monospace,monospace;font-size:.9em}pre{background:#f4f5f7;padding:.75rem;overflow:auto;border-radius:6px}
section{border-top:1px solid #d8dce0;padding:.5rem 0}h3{font-size:1rem;margin:.5rem 0}.n{color:#57606a;margin:.25rem 0}
.m{display:inline-block;min-width:4.5rem;text-align:center;border-radius:4px;padding:0 .4rem;color:#fff;background:#2f6f3e}
.m.write{background:#8a5a00}.m.destructive{background:#a1262c}
</style></head><body><h1>CoreCRM API <small>(preview)</small></h1>
<p>Read and change one workspace's data with an API key. Make a key in Settings, then API keys, and send it as <code>Authorization: Bearer &lt;key&gt;</code>. Everything is under <code>${escape(origin)}/api/v1</code>. The machine-readable description is <a href="/api/v1/openapi.json">openapi.json</a>.</p>
<h2>Good to know</h2><ul>
<li>Keys have scopes (such as <code>deals:read</code>) and act as the person who made them, never with more than that person can do.</li>
<li>Updates take only the fields that change. Records carry an <code>ETag</code>; send it back as <code>If-Match</code> to fail with 409 instead of overwriting a newer change.</li>
<li>Send an <code>Idempotency-Key</code> header on writes you may retry; the answer to the first try is replayed for 24 hours.</li>
<li>Lists return <code>items</code> and <code>nextCursor</code>; send the cursor back as <code>after</code>. Add <code>fields=id,name</code> to receive less.</li>
<li>Money is in minor units (cents). Dates are <code>YYYY-MM-DD</code>; times are ISO 8601.</li>
<li>Errors look like <code>{"error":"VALIDATION","message":"..."}</code>. 429 carries <code>Retry-After</code>.</li></ul>
${body.join("")}</body></html>`;
}
