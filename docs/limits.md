# Limits and what to know

What CoreCRM covers, what it deliberately leaves out, and what has been checked.

## What has been checked

- Install on a computer and on a server through the installer script, including starting from an empty database, backup, destroying the data and restoring it, and upgrading an existing database through versioned migrations.
- Isolation between workspaces, role limits, invitation single use, expiry and revocation, removal and ownership transfer, concurrent edits and retried requests, each in automated tests against a real PostgreSQL.
- First-run setup, the getting-started checklist, CSV import and export, the pipeline, settings and team screens, and the browser-only edition, each in a real browser. Every push runs these suites in continuous integration.

## What is not included

- Reminders, notifications, tasks, reports and change history. Deals carry a next action and notes, and CSV export covers companies and contacts.
- Email. Nothing is sent; invitations are links you pass on yourself, and a lost password is reset by an owner from the host (see [deploy](deploy.md#after-it-is-running)).
- Single sign-on, two-factor sign-in and per-record permissions. Access is by workspace and role (owner, admin, member).
- Import is limited to 1000 rows and 1 MB per file; split larger files.

## Things to keep in mind

- **Security.** Passwords are stored as salted hashes, sessions are cookie based, invitation tokens are stored only as hashes, the web process uses a database login that cannot change the schema or edit memberships, and writes must come from your own address. The code has not had an independent security audit. Report problems as described in [SECURITY.md](../SECURITY.md).
- **Behind a reverse proxy.** The server does not trust forwarded addresses, so sign-in rate limits are shared per proxy rather than per visitor.
- **Hosting platforms.** The Docker paths (your computer, your own server) are the ones the project's automated tests install end to end. The Render blueprint and the Railway steps follow those platforms' documented flows.
- **Browser-only edition.** Data lives in one browser on one device, one tab at a time. Download a full backup from Import and export regularly; clearing site data erases it.
- **Scale.** Built for small and medium teams on one database. No performance figures, uptime or support guarantees are published.
