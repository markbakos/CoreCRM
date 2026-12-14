# Self-hosting

CoreCRM runs as one web application plus PostgreSQL. For a step by step guide to installing it on your computer, a server with your own domain, or a hosting platform, read [deploy.md](deploy.md). This page covers how the pieces behave once it is running.

Deals, pipelines, teams, first-run setup, the getting-started checklist and CSV import and export all run on the server. Reminders, notifications and a calendar are included (see [notifications](notifications.md)); reports are not. The browser-only edition (a static build with no server) is described in [deploy.md](deploy.md#e-this-browser-only); it has no accounts, teams or invitations.

## Configuration

The application reads these environment variables. `./install.sh` creates the first three for you in a private `.env` file.

| Variable             | Purpose                                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_ADMIN_URL` | PostgreSQL address of the database owner. On start the app prepares an empty database and creates its own restricted login, then connects with that login. Recommended.                  |
| `DATABASE_URL`       | Alternative: the address of a restricted login you created yourself. The app then never uses owner credentials.                                                                          |
| `AUTH_SECRET`        | Long random value that signs sessions and derives the restricted login's password. Keep it across restarts; changing it signs everyone out.                                              |
| `APP_ORIGIN`         | The exact public address, for example `https://crm.example.com`, with no trailing slash. HTTPS is required except on localhost. Render and Railway addresses are detected automatically. |
| `SETUP_CODE`         | Optional. Overrides the generated setup code (8 to 64 letters, digits or dashes). `./install.sh --setup-code` sets it for you.                                                           |
| `HOST`, `PORT`       | Listen address and port. Defaults are `127.0.0.1` and `3000`; the container uses `0.0.0.0`.                                                                                              |

The app refuses to prepare a database that already holds other tables, so give CoreCRM its own database. Health endpoints: `/api/health/live` for the process and `/api/health/ready` for the database. Readiness reports `"setup": "pending"` until the first owner exists and `"complete"` afterwards, and returns HTTP 503 when the database is unavailable.

The web process uses a restricted database login with no permission to change the schema, create accounts directly or edit memberships. Those operations run through narrowly scoped database functions. Schema changes arrive as numbered migrations that the server applies on start (see [deploy.md](deploy.md#updating)); with a plain `DATABASE_URL` and no `DATABASE_ADMIN_URL` the server does not change the schema, so apply the files in `server/migrations` yourself.

## Background jobs

The server runs a worker inside the same process. It takes jobs from the `jobs` table in order, one worker per job even with several servers on the same database, and gives a job up to five attempts with waits of 30 seconds doubling to an hour. A job left running by a server that stopped is picked up again after two minutes. Handlers can run more than once, so each one is written to be safe to repeat. Finished jobs are removed after 14 days. Owners and admins can list, retry and cancel a workspace's jobs at `GET /api/workspaces/<id>/jobs`, `POST .../jobs/<jobId>/retry` and `.../cancel`. The browser-only edition has no worker.

The worker also runs on a schedule: every hour it checks for stalled deals, every 15 minutes it sends the daily digest to people whose chosen time has passed, and every night it removes expired reset links, mail log lines older than 90 days and old read notifications, and checks custom field values against their definitions (the result is kept for the health page). Reminders for tasks are queued when a task is saved and also run here, so a server that was down catches up when it starts again. Nothing here needs setting up.

## Backups

`./backup.sh` writes a compressed copy of the whole database to `backups/`, and `./restore.sh <file>` replaces the database with it after asking for confirmation. Backups contain accounts, password hashes and all records, so store them privately and away from the server. They do not include `.env`; keep your `AUTH_SECRET` and `POSTGRES_PASSWORD` somewhere safe as well. Restoring into a freshly installed copy on another machine works the same way.

## Database verification

With `DATABASE_URL` pointing at a disposable PostgreSQL database that already has `server/schema.sql` applied, `npm run test:db` exercises the schema constraints and rolls back its fixtures. `npm run test:db:concurrency` checks conflicting writes using two database connections, then removes only its own generated fixtures. Never run these against a database that holds real data.

## Initial owner and local recovery

The first owner is normally created in the browser by the setup screen described below. The terminal command is an alternative, and the way to recover access:

```sh
docker compose run --rm owner
```

Enter the workspace, owner name, email and password when prompted. Password input is hidden and must contain 12–128 characters. This creates the account and owner membership in one transaction. Repeating the same owner/workspace settings is safe; a different or partially initialized installation is rejected. Public registration is disabled, and no anonymous visitor can claim ownership. The command requires control of the installation host; do not expose it as an HTTP endpoint.

To replace an account password using host administration access, first stop the app and allow active requests to drain. Recovery is an offline operation: all app instances must remain stopped until the command finishes. This prevents an in-flight sign-in from issuing a session with the old password.

```sh
docker compose stop app
docker compose run --rm owner --recover
docker compose up -d app
```

Enter the existing email and replacement password. Existing sessions are revoked in the same transaction. Email recovery is not part of CoreCRM; reset endpoints are unavailable. This command is the current recovery path, with no permanent network backdoor. Keep host access private.

The service exposes only email sign-in and sign-out under `/api/auth/`, plus `/api/session` for current user and membership information. Cookie-authenticated POSTs require the exact `APP_ORIGIN`. Sessions live in PostgreSQL, expire after seven days without sliding renewal, use HttpOnly same-site cookies and are checked without a browser cookie cache. HTTPS origins use Secure cookies. The service does not trust forwarded IP headers; a reverse-proxy installation currently shares the proxy's rate-limit address. External hosting, SMTP and team workflows remain unvalidated.

`npm run test:db:identity` uses an installer `DATABASE_URL` with database/role creation permission to create a uniquely named temporary database and runtime login, exercise identity denials and recovery, then remove only those resources. Build the server first. Never supply this installer connection to the web service. CI runs this against its disposable Compose database.

## Company and contact APIs

The service provides authenticated list/detail/create/update endpoints at `/api/workspaces/:workspaceId/companies` and `/contacts`. Detail and update routes append the record ID. Every request checks current workspace membership; users cannot read or link records from another workspace. New records return HTTP201. Updates use PATCH with all editable fields and `expectedVersion`; a stale version returns HTTP409 and requires reloading the record before retrying. Create requests may include a `requestId`: retrying the same ID with the same values returns the originally created record, even if it has since been edited, while the same ID with different values returns HTTP409. Workspace IDs, versions and roles cannot be written through record payloads.

Lists return `items` and `nextCursor`, with `limit` default50/max100 and an optional opaque `after` cursor from the previous page. Name search uses `q` with literal wildcard characters. `archived` accepts `exclude` (default), `include` or `only`. Archive/restore changes `archivedAt`; records are not deleted. Shared email addresses and domains are allowed. The signed-in company and contact screens use these endpoints.

`npm run test:signed-in`, with an installer `DATABASE_URL` and both production builds present, drives the signed-in screens in a real browser against a temporary database. `npm run test:db:records`, with an installer `DATABASE_URL`, tests real persisted operations, two workspaces, shared-member access, foreign links, concurrent conflicts, pagination and archive/restore in a temporary database. Build the server first. It removes its own temporary resources and leaves the target database's business records untouched.

## Pipelines, deals and workspace settings

All routes live under `/api/workspaces/:workspaceId` and require current membership. Every workspace starts with a default sales pipeline (New, Qualified, Proposal, Negotiation, Won, Lost); stages are `open`, `won` or `lost`.

- `GET/PATCH /settings`: workspace name and default currency (ISO 4217). Only owners and admins can change settings.
- `GET /members`: members with roles, for owner pickers.
- `GET /pipelines`, `POST /pipelines`, `PUT /pipelines/:id`: owners and admins create pipelines and replace a pipeline's ordered stages with `expectedVersion`. A stage that still holds deals cannot be removed, and the last active pipeline cannot be archived.
- `GET /deals?pipelineId=…` (optional `q`, `ownerId`, `archived=include`; up to 1000 deals, `truncated` reports more), `POST /deals`, `GET/PATCH /deals/:id`, `POST /deals/:id/move` with `{ stageId, beforeId }`. Each deal has its own currency; amounts are integers in the currency's minor units, and values in different currencies are never added together. Creates accept a `requestId` for safe retries. Updates use `expectedVersion`; moves and reordering do not change other deals' versions.

`npm run test:db:deals`, with an installer `DATABASE_URL` and the server built, exercises these routes against a temporary database.

## Team, roles and invitations

Each workspace has exactly one owner, plus admins and members. Members work with companies, contacts and deals. Admins also edit settings and pipelines, invite people, change roles and remove members (never the owner). Only the owner can transfer ownership, which requires the owner's password again; the previous owner becomes an admin.

Owners and admins create invitation links under Settings → Team. A link is tied to one email address and role, works once, expires after seven days, and is shown only when created. Only a hash is stored. The secret sits in the URL fragment, so it is not sent to the server or in referrers, and the page removes it from the address bar. Creating a new link for the same address replaces the earlier one; links can also be revoked. Someone without an account chooses a password when opening the link; someone with an account signs in first, using the invited address. There is no public sign-up. Invitation lookups and acceptance are rate limited per client address.

Removing a member takes effect immediately. Their deals are given to another member or left unassigned, and their records and history stay. A member can leave a workspace unless they are its owner.

The web database login cannot create accounts or edit memberships directly. Accepting an invitation, changing roles, removing members and transferring ownership run through database functions that enforce these rules, including the single owner.

`npm run test:db:team` exercises the invitation and membership rules against a temporary database, and `npm run test:team` drives the same flows in a browser with two people.

## First-run setup in the browser

On a new installation, opening CoreCRM shows a one-time setup form: workspace name, your name, email and password, default currency and a starting pipeline (Sales, Services and projects, or Keep it simple). It creates the owner account and signs you in. Once any account exists the form is gone for good, so it cannot be used to take over a running installation.

Until setup is finished, whoever reaches the address first could complete it, so the form asks for a setup code. The code is printed in the application's startup log (`docker compose logs app`, or your host's log page) and `./install.sh` prints it for you. It is derived from `AUTH_SECRET`, so it stays the same across restarts, or you can choose your own with `SETUP_CODE`. Setup attempts are rate limited. The terminal command `docker compose run --rm owner` is an alternative that needs no code, and the two cannot both succeed.

`npm run test:db:setup`, `npm run test:setup` and `npm run test:db:bootstrap` check the setup rules, the form and the automatic database preparation.

## Getting started panel, import and export

New workspaces show a short checklist on the Pipeline page for owners and admins: add a company, add a contact, create a deal, invite a teammate. Ticks come from what exists in the workspace, so they are right on every device; only the choice to hide the panel is remembered, per person, in that browser. Invited members see a one-line welcome instead.

Import and export lives in the sidebar. Import takes a CSV file (up to 10 MB and 10,000 rows at a time) of contacts or companies: choose the file, check the matched columns, review a preview, then confirm. Nothing is saved before you confirm. Rows with a problem or that already exist (any of a contact's emails; same name or website for companies) are skipped by default, listed with the reason, and can be downloaded as a CSV to fix and retry. Contacts can name a company; a matching company is linked and a missing one is created. Comma, semicolon and tab separated files are understood. Extra columns can be matched to custom fields and to a second or third email and a second phone. Choose whether the file may only add records, only update the ones you already have, or both; a check before importing shows exactly what would be added, updated, skipped or not found, and nothing is saved until you confirm.

**Moving from the browser edition.** In the browser edition, Import and export has a workspace file that holds everything in that workspace. On a server, an owner or admin can load it into a workspace that has no records yet; it appears with the same fields, tags, shared views and history, and the people in it are assigned to you.

Export downloads all companies or all contacts, including archived ones, as UTF-8 CSV. Cells that begin with `=`, `+`, `-` or `@` get a leading apostrophe so spreadsheet programs do not run them as formulas.

`npm run test:db:imports` and `npm run test:import` cover the rules and the screens.
