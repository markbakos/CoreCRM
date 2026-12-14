# Webhooks

A webhook tells another system when something changes in a workspace, by sending a signed `POST` to an address you choose. Owners and admins set them up in **Settings, Developers**.

1. **Add a webhook:** a name, an address that starts with `https://`, and either every kind of change or the ones you choose.
2. Copy the **signing secret**. It is shown once. Your receiver uses it to check that a message came from CoreCRM.
3. Use **Send test** to see a `webhook.test` message arrive and appear in the delivery log.

## What is sent

```json
{
  "id": "8c1f…",
  "type": "stage_changed",
  "occurredAt": "2026-12-14T10:15:00.000Z",
  "workspaceId": "…",
  "actorId": "…",
  "viaApiKey": false,
  "subject": { "type": "deal", "id": "…" },
  "data": { "from": "…", "to": "…" }
}
```

`type` is the kind of change (`created`, `field_changed`, `amount_changed`, `stage_changed`, `owner_changed`, `note_added`, `note_edited`, `task_created`, `task_completed`, `task_reopened`, `archived`, `restored`, `merged`, `merged_into`, `merge_undone`). `subject` is the company, contact or deal it is about. `data` is what the timeline records for it. `viaApiKey` is true when an API key made the change, so an integration can ignore its own.

A message does not carry the whole record. Fetch it through the [API](api.md) when you need it. `id` is unique per change: use it to ignore a message you already handled.

Headers: `CoreCRM-Event` (the type), `CoreCRM-Delivery` (this delivery) and `CoreCRM-Signature`.

## Checking the signature

`CoreCRM-Signature` is `t=<unix seconds>,v1=<hex>` where `v1` is an HMAC-SHA256, keyed with the signing secret, of `<t>.<raw body>`. Compute it over the raw bytes you received, compare in constant time, and reject a `t` that is more than a few minutes old.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function isFromCoreCrm(secret, rawBody, header) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = createHmac("sha256", secret)
    .update(`${parts.t}.${rawBody}`)
    .digest();
  const given = Buffer.from(parts.v1 ?? "", "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```

```python
import hashlib, hmac, time

def is_from_corecrm(secret: str, raw_body: bytes, header: str) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(","))
    if abs(time.time() - int(parts["t"])) > 300:
        return False
    expected = hmac.new(secret.encode(), parts["t"].encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))
```

## Delivery, retries and the log

- A change is queued **together with the change itself**: if the change fails, nothing is sent; if it succeeds, it is not lost, even when the server restarts.
- Answer with any `2xx` within 10 seconds. Anything else, or no answer, counts as a failure and the message is tried again up to six times in all, waiting longer each time (30 seconds, then 1, 2, 4 and 8 minutes). Redirects are not followed.
- Deliveries can arrive more than once and out of order. Use `id` to ignore repeats and `occurredAt` to order.
- Each webhook has a **log** of its recent deliveries (kept for 30 days) with the result and the reason for any failure. **Resend** sends one again, for example after fixing the receiver.
- After 10 failed deliveries in a row the webhook is switched off and says why. Fix the receiver and switch it on again.

## Where messages can go

CoreCRM will not send to private networks, so a webhook cannot be used to reach services inside your own infrastructure: addresses on loopback, private, link-local (including cloud metadata), carrier-grade and reserved ranges are refused, whether written as numbers or reached through a name. The name is resolved once and the connection goes to exactly the addresses that were checked. The address must be `https://` and carry no user name or password.

If you run CoreCRM yourself and need to send to a service on your own network, start the server with `WEBHOOKS_ALLOW_PRIVATE=1`. That also allows plain `http://` addresses. Only do this when every owner and admin of every workspace on that installation is trusted with network access from the server.

The signing secret is stored in the database so that CoreCRM can sign each message; protect database backups as you would the rest of the data.
