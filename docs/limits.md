# Limits and what to know

What CoreCRM covers, what it deliberately leaves out, and what has been checked.

## What has been checked

- Install on a computer and on a server through the installer script, including starting from an empty database, backup, destroying the data and restoring it, and upgrading an existing database through versioned migrations.
- Isolation between workspaces, role limits, invitation single use, expiry and revocation, removal and ownership transfer, concurrent edits and retried requests, each in automated tests against a real PostgreSQL.
- Tasks, notes, the timeline, My day and search, in automated tests against a real PostgreSQL, in a real browser, and in the browser edition. Upgrading a 1.0 database keeps its data and turns each open deal's next action into a task.
- Custom fields, tags, saved filters and views, bulk changes, duplicate review with merge and undo, extra emails and phones, import update modes with a check before importing and a 10,000-row import, and the workspace file, each in automated tests against a real PostgreSQL and in a real browser, with fields, filters, search, merge with undo and the workspace file repeated in the browser edition.
- First-run setup, the getting-started checklist, CSV import and export, the pipeline, settings and team screens, and the browser-only edition, each in a real browser. Every push runs these suites in continuous integration.

## What is not included

- Reminders, notifications and reports. Tasks and a timeline of notes and changes are included, but nothing is sent when a task falls due, and CSV export covers companies and contacts.
- Search is by text fragments, not by meaning or typos. Each search shows at most five results per kind, and the task lists show up to 200 tasks.
- A task has one assignee and no repeat. Due dates follow the workspace time zone (Settings, General), chosen from the browser's when the workspace is created.
- Email. Nothing is sent; invitations are links you pass on yourself, and a lost password is reset by an owner from the host (see [deploy](deploy.md#after-it-is-running)).
- Single sign-on, two-factor sign-in and per-record permissions. Access is by workspace and role (owner, admin, member).
- Import is limited to 10,000 rows and 10 MB per file; split larger files. Importing never erases a field: a blank cell leaves the stored value as it is.
- Custom fields are for companies, contacts and deals, up to 60 active fields for each; archived fields keep their values. Money in a filter is entered in minor units (cents). Filters cannot yet match on a linked company or contact, and the grid has no column resizing, reordering or inline editing.
- Lists page with an offset, so jumping very deep into a very large list is slow (about 0.9 seconds at record 50,000 of 100,000). Bulk changes apply to at most 5,000 records at a time. A bulk change can be undone from its message for about 30 seconds.
- A merge can be undone for 7 days. A record can have up to 20 tags. Extra emails and phones on a contact (up to 10 in all) are additional to the main email and phone; search, duplicate checks and import matching use all of them; the main ones are what lists, exports and the timeline show.
- The workspace file moves a whole workspace from the browser edition into an empty server workspace. It carries records, fields, tags, shared views and history, not accounts or sign-in details; people in the file are mapped to the person loading it.

## Things to keep in mind

- **Security.** Passwords are stored as salted hashes, sessions are cookie based, invitation tokens are stored only as hashes, the web process uses a database login that cannot change the schema or edit memberships, and writes must come from your own address. The code has not had an independent security audit. Report problems as described in [SECURITY.md](../SECURITY.md).
- **Behind a reverse proxy.** The server does not trust forwarded addresses, so sign-in rate limits are shared per proxy rather than per visitor.
- **Hosting platforms.** The Docker paths (your computer, your own server) are the ones the project's automated tests install end to end. The Render blueprint and the Railway steps follow those platforms' documented flows.
- **Browser-only edition.** Data lives in one browser on one device, one tab at a time. Download a full backup from Import and export regularly; clearing site data erases it.
- **Scale.** Built for small and medium teams on one database. No performance figures, uptime or support guarantees are published.

## Known gaps in 1.2

- Saved views, bulk changes and filters are on the company and contact lists. The deals screen has custom fields, tags and pinned card fields, but not yet filters, views or bulk changes; because of that, the bulk actions to change owner or move deals to a stage are in the API only.
- Tags can be created and applied; renaming, recolouring, merging and deleting tags is in the API only.
- A field's default value is honoured by the API but cannot yet be set in the field editor.
- CSV export is unchanged from 1.1: companies and contacts with the standard columns. Use the workspace file for a complete copy.
- Import update modes match companies by website or name and contacts by any of their emails; there is no external id.
- Grid headers are not sticky and there is no cell-by-cell keyboard navigation.
