# Connecting an AI assistant

CoreCRM speaks the Model Context Protocol, so assistants such as Claude can look things up and, if you allow it, make changes. It uses the same keys, access and audit trail as the [API](api.md).

## Set it up

1. In **Settings, Developers**, make a key. Choose _Read only_ to let an assistant look things up, or _Read and write_ to let it change data. For writes, tick **A person approves its changes first** unless you fully trust the assistant.
2. Under **Connect an assistant**, copy the setup for your assistant and put the key where it says `YOUR_KEY`. A newly made key also shows a ready-to-run command for Claude Code.
3. Use **Check connection** with the key to see that the server accepts it and how many tools, resources and prompts it is offered.

The server address is `https://your-server/mcp`. It uses Streamable HTTP with the key as a bearer token, and works with any client that supports that. Browser-only editions have no server and no connector.

## What the assistant can do

- **Tools:** one for every public API route (list, get, create, update, archive, move a deal, add a note, search, My day, the calendar, filtered record queries). A tool is offered only when the key's access allows it, and the key's access is checked again on every call. Changes can be made safely twice with an `idempotencyKey`.
- **Resources:** the workspace, pipelines with their stages, custom fields, tags and saved views, and any company, contact, deal or task by id, with its timeline.
- **Prompts:** a daily briefing, a deal review, logging a call as a note, and a pipeline health check.

## Keeping it safe

- Text in your records (a note, a company name, an email subject) reaches the assistant as data, marked as such and with angle brackets and ampersands escaped, so a record cannot pretend to be an instruction or close the data marker. This reduces the risk of a planted instruction being followed; it cannot remove it. Keep write access narrow and use approval for anything that matters.
- A key set to need approval saves its changes as suggestions. They appear in **Suggestions** with what would change, and nothing happens until a person approves (see [API](api.md#keys-that-need-approval)).
- Each call counts against the key's rate limit, and a single answer is limited to 100 KB: when a result is too large the assistant is told to ask for fewer rows or fields.
- Changes made by an assistant are recorded in the timeline and the audit log under the key's name. Revoking the key stops it at once.
- There is no sign-in prompt for assistants: access is by key only. Sign-in flows for hosted assistants are not part of this release.

## Limits

- Replies are single JSON answers; there is no streaming or progress reporting.
- A tool call acts as the person who made the key, never with more than the key allows.
- This connector has not had an independent security review (see [security](security.md)).
