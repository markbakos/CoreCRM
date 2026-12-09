# Local self-hosted evaluation

This packaging runs CoreCRM and PostgreSQL on your own machine for evaluation. It is not a production deployment. The identity service supports installer-created accounts and database sessions, and the signed-in screens save companies and contacts through workspace-scoped APIs with conflict checks. Deals, pipelines and team management also run on the server; reminders, import/export and reports are not available yet, and the fictional browser-local workspace remains available only in demo mode.

Install Node.js 24 and Docker with Compose, then run from the repository root:

```sh
npm run setup:local
docker compose up --build -d --wait
```

Open http://localhost:3000. To use another local port, set both `CORECRM_PORT` and the matching `APP_ORIGIN` in `.env` before starting. `APP_ORIGIN` must exactly match the browser origin, without a trailing slash; HTTPS is required outside loopback. The application binds to loopback only; PostgreSQL is not published to the host.

Setup creates private `.env` credentials for the database installer, restricted app login and session signing. Re-running adds missing settings while retaining existing values; duplicate or malformed entries are rejected. Keep this file private. Database passwords must be hexadecimal tokens because they are embedded in connection URLs. Changing them in `.env` does not change credentials in an initialized database. Preserve `AUTH_SECRET` across restarts; changing it invalidates existing signed session cookies.

The health endpoints are http://127.0.0.1:3000/api/health/live for process liveness and http://127.0.0.1:3000/api/health/ready for database connectivity and required bootstrap tables. Readiness returns HTTP 503 when PostgreSQL or required tables are unavailable. A missing frontend build prevents server startup with an actionable error. Use the configured port if changed.

PostgreSQL data lives in the named `postgres-data` Docker volume. On first initialization of a fresh PostgreSQL volume, the database runs `server/schema.sql` followed by `server/init-runtime.sh`. The web process receives a restricted database login, with no schema, identity creation or membership administration permissions. Installer credentials are available only to the separate `owner` service. Editing that file affects fresh volumes only; existing databases are not automatically changed, reset, or updated. There are no versioned migrations yet. Use a separate Compose project and volume for schema testing.

To make a logical database backup, run:

```sh
docker compose exec -T db pg_dump -U corecrm corecrm > corecrm-backup.sql
```

Store backups securely and separately from the host. This backup does not include browser-local CRM records. Stop the containers with `docker compose down`; keep the volume to preserve database data. Backup and restore procedures have not yet been validated for a production deployment.

## Database verification

With the evaluation stack running, `npm run test:db` exercises bootstrap constraints and rolls back its fixtures. `npm run test:db:concurrency` checks conflicting writes using two database connections, then removes only its own generated fixtures. Run these against a disposable development installation. The signed-in company and contact screens use those tables; deals are not yet connected.

## Initial owner and local recovery

After a fresh database initializes, run the trusted installer command:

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

Enter the existing email and replacement password. Existing sessions are revoked in the same transaction. Email recovery is not yet configured; reset endpoints are unavailable. This command is the current recovery path, with no permanent network backdoor. Keep host access private.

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

Until setup is finished, whoever reaches the address first can complete it. If the address is public, set `SETUP_CODE` to a secret value before starting the server; the form then asks for it. Setup attempts are rate limited. The terminal command `npm run owner` still works as an alternative and for account recovery, and the two cannot both succeed.

`npm run test:db:setup` and `npm run test:setup` check the setup rules and the form.

## Getting started panel, import and export

New workspaces show a short checklist on the Pipeline page for owners and admins: add a company, add a contact, create a deal, invite a teammate. Ticks come from what exists in the workspace, so they are right on every device; only the choice to hide the panel is remembered, per person, in that browser. Invited members see a one-line welcome instead.

Import and export lives in the sidebar. Import takes a CSV file (up to 1 MB and 1000 rows at a time) of contacts or companies: choose the file, check the matched columns, review a preview, then confirm. Nothing is saved before you confirm. Rows with a problem or that already exist (same email for contacts; same name or website for companies) are skipped by default, listed with the reason, and can be downloaded as a CSV to fix and retry. Contacts can name a company; a matching company is linked and a missing one is created. Comma, semicolon and tab separated files are understood.

Export downloads all companies or all contacts, including archived ones, as UTF-8 CSV. Cells that begin with `=`, `+`, `-` or `@` get a leading apostrophe so spreadsheet programs do not run them as formulas.

`npm run test:db:imports` and `npm run test:import` cover the rules and the screens.
