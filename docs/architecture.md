# Application structure

CoreCRM is a React/TypeScript client, a Fastify service in the same repository, and one editable PostgreSQL schema. The same client and the same server route code run in three editions:

- **Shared server edition.** The service serves the built client and the API, backed by PostgreSQL. Accounts, teams and invitations exist only here.
- **Browser-only edition.** A static build in which the server's route modules and `server/schema.sql` run inside the browser on PGlite (PostgreSQL compiled to WebAssembly), persisted in IndexedDB. There are no accounts; a single tab owns the data.
- **Demo.** The original fictional-data workspace, kept in browser storage, available only in demo mode (`npm run dev:demo`). It is separate from the other two and shares none of their persistence.

## Frontend

`src/app` composes navigation, the signed-in shell and global styles. Each feature under `src/features` owns its screens, API client, models and hooks, and exposes a deliberate public `index.ts`:

| Feature                             | Responsibility                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| `auth`                              | session, sign-in, revalidation on tab focus                                                    |
| `setup`                             | first-run setup screen and its status check                                                    |
| `deals`                             | pipeline board and table, deal editor, optimistic moves with rollback, workspace settings data |
| `relationships`                     | company and contact lists, editors and pickers                                                 |
| `settings`                          | general settings and pipeline stage editor                                                     |
| `team`                              | members, invitations, role changes, removal, ownership transfer, joining by link               |
| `onboarding`                        | getting-started checklist and member welcome                                                   |
| `data-transfer`                     | CSV import wizard and export                                                                   |
| `insights`, `pipeline`, `workspace` | demo-edition screens and storage; Insights still shows demo data                               |

Shared UI in `src/shared/ui` never imports feature code ([components](components.md)), styled only through the tokens and primitives in the [design system](design-system.md). Server state is read through each feature's typed API client, which validates every response with zod. Drafts and filters stay feature-local; visible rows and totals are derived. Hash navigation works on static hosting. Guards preserve unsaved drafts across Escape, backdrop clicks and browser back navigation.

Deal moves are optimistic: the board updates at once, moves are serialised, and a rejected move rolls back with a message. Money is stored as whole minor units with an ISO currency per deal, and totals are shown per currency, never summed across currencies. Writes use an expected version so a concurrent change returns a conflict instead of overwriting.

A small `isLocalMode` flag (`src/shared/lib/appMode.ts`) hides what the browser-only edition cannot do: sign-out, the team section and the checklist's invite step. Code for the browser database is imported only behind that flag, so ordinary builds do not contain it.

## Service

`server/src/server.ts` builds a testable Fastify app; `main.ts` owns configuration, one bounded connection pool, startup and shutdown. Routes live in focused modules: `relationships`, `pipelines`, `deals`, `workspace-settings`, `team`, `imports`, `setup` and the auth routes. All workspace routes go through one access wrapper that checks the session and live membership, then runs the work in a single transaction. `roles.ts` holds the role types and `http-errors.ts` the single mapping from errors to responses, so the server and the browser-only edition behave identically.

`bootstrap.ts` lets the service start from an empty database given only the owner connection and `AUTH_SECRET`: it applies the schema, creates a restricted login whose password is derived from the secret, and the service then connects as that login. A setup code derived from the same secret guards first-run setup. `GET /api/health/ready` reports whether setup is pending or complete.

## Database

`server/schema.sql` is the only schema file. It creates identity tables for the pinned authentication library, workspaces, memberships, companies, contacts, pipelines with ordered stages, deals, and invitations. Scoped foreign keys reject cross-workspace links, and triggers keep company and contact links consistent. Deal order within a stage is kept by position under a pipeline lock. Referenced records are protected from deletion; archiving preserves links.

The web process uses a non-owner login with explicit grants only. It cannot change the schema, create accounts or edit memberships directly. Those operations are narrowly scoped functions (`setup_first_owner`, `accept_invitation`, `change_member_role`, `remove_member`, `transfer_ownership`) that enforce the rules, including exactly one owner per workspace. Invitation tokens are stored only as hashes.

Until the first stable release there are no versioned migrations: editing the schema affects new databases only, and the documented way to move between versions is backup, export, fresh install. See [deploy](deploy.md#updating).

## Packaging

`Dockerfile` builds one image (non-root) containing the built client, the server and the schema. `compose.yaml` builds it from source, `compose.image.yaml` uses the published image, and `compose.domain.yaml` adds a Caddy proxy for automatic HTTPS. `install.sh` creates private settings and starts the stack, from a clone or straight from the web. `backup.sh` and `restore.sh` copy the whole database. Workflows publish the container image and the browser-only edition. [Deploy](deploy.md) and [self-hosting](self-hosting.md) describe operation and limits.
