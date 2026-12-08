# Application structure

CoreCRM has a React/TypeScript client, a same-repository Fastify service, and an editable PostgreSQL bootstrap schema. The current interface remains a browser-local evaluation: the service serves static files, provides installer-provisioned authentication and checks database readiness; workspace-scoped company/contact APIs are implemented; the client still uses its browser adapter.

## Frontend

`src/app` composes navigation, features and global styles. `src/features/pipeline` owns deal validation, filtering, summaries, fixtures and editing. `src/features/relationships` owns company/contact records and editors. `src/features/workspace` owns the aggregate, reference validation, browser storage and mutation state. Domain features expose deliberate public exports; shared UI never imports feature models or persistence.

Records link by ID. Renames update linked deal displays, archived records preserve links, and invalid or mismatched relationships are rejected before saving. Older browser deals remain readable as unlinked values rather than guessing identities from names. One aggregate save avoids partial updates between independent browser stores.

Drafts and filters stay feature-local. Visible rows and totals are derived. Shared record lists have typed columns, stable sorting and 25-row pages. Hash navigation works on static hosting; guards preserve dirty drafts and browser history on cancellation. Filters and record IDs are not yet shareable URLs.

ECharts loads only for insights and registers required modules. Resize observation and chart cleanup are contained in that feature; a table exposes exact values. Shared UI APIs are documented in [components](components.md).

The browser adapter is limited to fictional evaluation data and 500 records per collection. It rejects stale-tab snapshots, but this is not an atomic multi-writer guarantee. It does not supply authentication, backups, server persistence or production authorization.

## Service and database

`server/src/server.ts` creates a testable Fastify app with an injected database check and optional static root. `server/src/main.ts` owns configuration, one bounded PostgreSQL pool, startup and shutdown. Health endpoints distinguish process liveness from database connectivity and hide internal errors. Unknown API routes and missing assets return 404.

`server/schema.sql` creates workspaces, companies, contacts, deals, membership and the pinned authentication library's identity/session tables. Scoped foreign keys reject cross-workspace links; company/contact consistency is enforced when deals or contacts change. Referenced business records are protected from deletion; archive preserves relationships. Unknown amounts are nullable and known amounts use exact USD minor units. Stages match the six implemented UI values until configurable pipelines are implemented.

The bootstrap is editable during pre-release development and applies only to a fresh database volume. Existing databases are not automatically changed or reset. No versioned migration history exists yet. The web service uses a non-owner database login with explicit grants. Better Auth handles email/password verification and database sessions; public signup and unused auth endpoints are unavailable. A trusted local installer creates ownership atomically, and the session endpoint checks live membership on every request. Company/contact APIs enforce session membership, strict inputs and workspace-scoped SQL in transactions. Updates require an expected version and return a conflict instead of overwriting a newer change. Lists use bounded ID cursors; archive preserves linked records. Deals and frontend persistence integration remain upcoming. Offline installer password recovery revokes existing sessions; email recovery is not configured.

## Local packaging

Docker Compose runs the app and PostgreSQL with the database on an internal network, generated private configuration, named data storage and a loopback-only application port. The application runs as a non-root container user. [Self-hosting](self-hosting.md) describes setup and current limits. This is an exercised local evaluation path, not a supported public production deployment or capacity guarantee.
