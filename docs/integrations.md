# Connecting other tools

Anything that can send HTTP requests can work with CoreCRM through the [API](api.md), and anything that can receive them can listen to [webhooks](webhooks.md). Make a key in **Settings, Developers** first; for a single connection use the narrowest access that works.

## Runnable examples

The `examples` folder holds small, dependency-free programs. They are run against the server in the project's automated tests, so they match how the API behaves. Each needs `CRM_URL` (your server), `CRM_WORKSPACE` (the workspace id, shown by the `whoami` route) and `CRM_KEY`.

| File                            | What it shows                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `examples/curl.sh`              | List companies and add one, safe to run twice                                                                                                                    |
| `examples/crm.mjs`              | Node 20 or newer: paging through every company, a retry-safe create, a partial update that refuses to overwrite someone else's change, waiting when rate limited |
| `examples/crm.py`               | Python 3 standard library: list and create                                                                                                                       |
| `examples/webhook-receiver.mjs` | Checking a webhook signature, a changed body and an old message                                                                                                  |

## No-code tools

These steps use each tool's HTTP request step against the API. They are written from the API's behavior; the tools themselves are not exercised by the project's tests, so check the field names against your version of the tool.

**n8n.** Add an _HTTP Request_ node. Method `POST`, URL `https://your-server/api/v1/workspaces/<workspace id>/companies`, authentication _Generic credential type, Header Auth_ with name `Authorization` and value `Bearer <key>`, body type JSON. To react to changes, add a _Webhook_ node, give its production URL to a CoreCRM webhook, and fetch the record the message names with a second HTTP Request node.

**Make.** Use _HTTP, Make a request_: URL as above, method `POST`, a header `Authorization: Bearer <key>`, body type _Raw_, content type _JSON_. For incoming changes use _Webhooks, Custom webhook_ and paste its address into a CoreCRM webhook.

**Zapier.** Use _Webhooks by Zapier, Custom Request_: method `POST`, URL as above, data pass-through off, headers `Authorization: Bearer <key>` and `Content-Type: application/json`. For incoming changes use _Catch Hook_ and paste its address into a CoreCRM webhook.

Tips for all three: send an `Idempotency-Key` header with a value unique to the run so a retry never adds a second record; keep the key in the tool's credential store; and note that CoreCRM webhooks need an address reachable from the internet over `https`, so a tool on your own computer needs a tunnel.
