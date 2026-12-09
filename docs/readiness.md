# Delivery readiness

CoreCRM is a pre-release. A person can install it, create a workspace, invite a colleague and manage companies, contacts and deals with persisted, shared data. That is not a claim of production readiness: the items below are still open.

## What has been exercised

- Install on a computer and on a server through the installer script, including starting from an empty database, backup, destruction of data and restore.
- Isolation between workspaces, role limits, invitation single use, expiry and revocation, removal and ownership transfer, concurrent edits and retried requests, each in automated tests against a real PostgreSQL.
- First-run setup, the getting-started checklist, CSV import and export, the pipeline, settings and team screens, and the browser-only edition, each in a real browser.

## Still open before a stable release

- A security review of sign-in, sessions, invitations and the setup flow, and a review of the server's behaviour behind a reverse proxy (it does not trust forwarded addresses, so rate limits are shared per proxy).
- Reminders, notifications, tasks and change history are not built. Reports are not built; the Insights page still shows demo data. No email is sent; invitations are shared as links.
- Hosted deployments on Render and Railway are described and the Render blueprint is provided, but neither has been run on a live account. Real HTTPS certificate issuance for a custom domain has not been exercised.
- Database upgrades are not migrated. Moving to a version with a different schema means backup, export and a fresh install.
- Load, large data volumes, accessibility audit and cross-browser checks beyond one Chromium-family browser have not been recorded. Import is limited to 1000 rows and 1 MB per file.
- The browser-only edition stores data only in one browser. It is a convenience edition, not a backup strategy.
- Owner visual review of the screens on desktop and mobile is pending.

No performance figures, uptime or support guarantees are published.
