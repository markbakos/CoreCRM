# Security model of the API and webhooks

This describes what the API keys, webhooks and audit log protect against, how, and what has not been checked. For reporting a problem see [SECURITY.md](../SECURITY.md).

## What is protected

- **Customer data in a workspace**, from anyone without access, from keys that were not given it, and from other workspaces.
- **The server's network**, from being reached through a webhook address.
- **Accountability**: who made a key, a webhook or a setting change, and which key made a change to a record.

## Controls

**Keys.** A key is 32 random bytes behind the prefix `crm_live_`, so secret scanners recognise it. Only its SHA-256 is stored. The key is shown once. Every request re-checks the key: that it exists, is not revoked or expired, belongs to the workspace in the address (otherwise the answer is "not found", not "forbidden"), that its maker is still a member, that it holds the permission the route needs, and that it is under its rate limit. The role used is the lower of the maker's role and the key's ceiling. Keys can never manage keys, webhooks, people or settings.

**One list of public routes.** Each public route is declared once with its permission, parameters and response. The `/api/v1` address accepts only declared routes, accepts only bearer keys (not browser cookies), and the application's other routes refuse bearer keys. The documentation is generated from the same list, and a test fails when a route is added without a declaration, a permission or the isolation checks.

**Responses.** On `/api/v1`, every response is checked against its declaration and fields that are not declared are removed. A mismatch is a server error that is logged, not a quiet leak.

**Isolation tests.** An automated suite exercises every public route with: each missing permission, read-only keys against writes, a key from another workspace, links to another workspace's records, extra fields that try to set protected values, revoked and expired keys, and hostile text in the key.

**Webhooks.** Addresses are limited to `https://` public destinations. The name is resolved once, every resolved address is checked against private, loopback, link-local, carrier-grade, multicast and reserved ranges (including IPv4 written inside IPv6), and the connection is made to those addresses. Redirects are not followed and the response body is not read. Messages are signed with HMAC-SHA256 over a timestamp and the body.

**Audit log.** Making and revoking keys, webhook changes, role and membership changes, invitations, workspace settings, email settings and exports are recorded in the same transaction as the action, with the person and the key. The application's database login can add and, for retention (400 days), remove entries, but not edit them. Key values and secrets are never recorded.

## Approval for keys

A key set to need approval cannot change data by itself: its changes are stored as suggestions and made only when a person approves them, under that key's access at that moment. This limits what a misled assistant can do, not what it can read.

## Known limits

- The webhook signing secret is stored readable so messages can be signed. Anyone with the database or a backup can sign messages as CoreCRM.
- A key is a bearer credential: whoever holds it has what it grants until it expires or is revoked. There is no per-IP restriction.
- Rate limits are counted per valid key, in the database. Requests with a key that does not exist cannot be counted against a key and are not limited by CoreCRM; put a rate limit in front of the server (a reverse proxy) if it is exposed to the internet.
- The audit log is not tamper-proof against someone with full database access.
- The code has **not** had an independent security review. One is recommended before relying on the write API for sensitive data.
