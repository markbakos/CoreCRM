# API

CoreCRM has a public API for reading and changing a workspace's data from scripts, automations and other programs. It is a **preview**: new fields and routes may appear in any release, and anything that would break existing callers is announced in the [changelog](../CHANGELOG.md) first.

The machine-readable description is served by every installation at `/api/v1/openapi.json` (OpenAPI 3.1), and a readable reference with `curl` examples at `/api/v1/docs`. Neither needs a key and neither contains any data.

## Keys

1. Sign in as an owner or admin and open **Settings, Developers**.
2. Choose **Make a key**: a name, the access (read only, read and write, or by kind of data), the most the key may act as, and when it expires (one year unless you choose otherwise).
3. Copy the key. It looks like `crm_live_…` and is shown **once**; CoreCRM keeps only a fingerprint of it. Keep it in a secret store, never in code or chat.

A key acts as the person who made it, never with more access than that person has, and never more than the ceiling you chose. If that person leaves the workspace or loses their role, the key stops working. Revoke a key from the same page and it stops at once. Changes made with a key show in the timeline and the audit log with the key's name.

Send the key on every request:

```
curl -H "Authorization: Bearer $CRM_KEY" https://crm.example.com/api/v1/workspaces/$WORKSPACE_ID/whoami
```

`whoami` works with any valid key and returns the workspace, the person the key acts as and the key's permissions. The workspace id is also in the address of the app when you are signed in.

Keys work only under `/api/v1` and only for this API. A key is refused on the app's own routes, and a signed-in browser session is refused on `/api/v1`.

## What a key can reach

Permissions are named `kind:read` and `kind:write` for companies, contacts, deals, tasks, notes and tags, with read-only access to pipelines, custom fields, saved views and activity. A request needs the permission for what it touches. Searching, My day and the calendar read several kinds of record, so they need every one of those read permissions; querying companies, contacts or deals needs that kind's read permission.

Routes include list, get, create and update for companies, contacts and deals; moving a deal; creating, updating, completing, reopening, rescheduling, snoozing and archiving tasks; notes and the timeline of a record; tags; pipelines, custom fields and views; `whoami`, My day, the calendar, search and general record queries. `/api/v1/docs` has the full list with the permission each one needs.

Not in the API: managing keys, webhooks, people, settings, imports, merging and deleting records. Those stay in the app.

## Keys that need approval

When you make a key, tick **A person approves its changes first** for keys that write. Reads work as usual, but every other request (create, update, delete, move) is saved as a suggestion and answered with `202` and `{ "suggestedChange": { "id": "…", "status": "pending" }, "message": "…" }`. Nothing changes until an owner, admin or the person who made the key approves it in **Suggestions**, where they see each field now and as it would become, can correct text and number fields, or reject it with a reason.

An approved change is made through the same route as the key, so it is checked again then: a key that was revoked or narrowed since cannot be used to make it, and a record that changed or went away makes the suggestion show as "could not be made". Sending the same request again while it waits is the same suggestion; a key can have 100 waiting at once. Decided suggestions are kept 90 days, and approvals and rejections are in the audit log.

## Making requests

Everything is JSON. Money is in minor units (cents). Dates are `YYYY-MM-DD`; times of day are `HH:MM`; instants are ISO 8601.

- **Create** with the fields you have; optional text fields start empty.
- **Update** (`PATCH`) with only the fields that change. The rest of the record is kept.
- **Lists** return `items`, `total` and `nextCursor`. Send the cursor back as `after` for the next page; `limit` is up to 100. Add `fields=id,name` to receive only those fields.
- **Query** records with any mix of filters, sorting and text search through `POST /query/company|contact|deal`. `GET /query/<kind>/fields` lists what can be filtered, with each field's operators. The call only reads.

### Not overwriting someone else's change

Every record has a `version`, also sent as an `ETag`. Send it back as `If-Match: "3"` (or `expectedVersion` in the body) on an update, and a change made in between fails with `409` instead of being overwritten. Without it, an update applies to the version that was current when the request was read.

### Retrying safely

Add `Idempotency-Key: <any unique text up to 200 characters>` to a write you may retry. The first try does the work; a retry with the same key and the same request returns the first answer (with `Idempotent-Replayed: true`) without doing it twice, even if both arrive at once. The same key with a different request is refused with `422`. Keys are remembered for 24 hours and are separate for each API key.

### Errors and limits

Errors look like `{"error":"VALIDATION","message":"…"}`. The usual statuses are `400` (fix the request), `401` (key missing, wrong, expired or revoked), `403` (the key lacks a permission), `404`, `409` (changed since you read it), `422` and `429`.

Each key is limited to 120 requests a minute unless it was made with another limit; a `429` carries `Retry-After`. A workspace can have up to 50 active keys.

## Good habits

- One key per program, named for it, with the least access it needs and a short expiry.
- Keep a key for reading separate from one that writes.
- Check **Settings, Audit log** now and then: it shows when each key was made, revoked and first used each hour.
- Prefer webhooks ([see webhooks](webhooks.md)) to polling.

How the access checks work and what has and has not been verified is in [security](security.md).
