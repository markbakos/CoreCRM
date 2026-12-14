// A small client for the CoreCRM API in Node 20+ (no packages). Run: node examples/crm.mjs
// Needs CRM_URL, CRM_WORKSPACE and CRM_KEY. Shows paging, a retry-safe create and a partial update with If-Match.
const { CRM_URL, CRM_WORKSPACE, CRM_KEY } = process.env;
const base = `${CRM_URL}/api/v1/workspaces/${CRM_WORKSPACE}`;

async function request(method, path, body, headers = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      authorization: `Bearer ${CRM_KEY}`,
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 429) {
    // Rate limited: wait as long as the server says, then try again.
    await new Promise((done) =>
      setTimeout(done, Number(response.headers.get("retry-after") ?? 1) * 1000),
    );
    return request(method, path, body, headers);
  }
  const data = await response.json();
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${data.message}`);
  return { data, etag: response.headers.get("etag") };
}

/** Every company, following the cursor page by page. */
export async function* allCompanies() {
  let cursor = "";
  do {
    const { data } = await request("GET", `/companies?limit=100${cursor}`);
    yield* data.items;
    cursor = data.nextCursor
      ? `&cursor=${encodeURIComponent(data.nextCursor)}`
      : "";
  } while (cursor);
}

const { data: made } = await request(
  "POST",
  "/companies",
  { name: "Node Example Co" },
  { "idempotency-key": "example-node-company" },
);
const { etag } = await request("GET", `/companies/${made.id}`);
// Only the fields sent change; If-Match refuses the update when someone else changed the record meanwhile.
const { data: updated } = await request(
  "PATCH",
  `/companies/${made.id}`,
  { industry: "Software" },
  { "if-match": etag },
);
let count = 0;
for await (const company of allCompanies()) if (company.id) count++;
console.log(
  `${updated.name}: ${updated.industry}; ${count} companies in total`,
);
