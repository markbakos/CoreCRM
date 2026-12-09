# CoreCRM

A CRM for companies that want to deploy, operate, and own their customer relationships and data.

## Run locally

Requires Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The initial evaluation workspace contains fictional companies, contacts and deals. Create and edit deals, drag them between stages or reorder them, change owner, add next actions and notes, search/filter, switch between board and table, and inspect current deal values by stage. Each card also has a Move control for choosing a stage and position without dragging; drag handles support Space, arrow keys and Escape. Create/edit, search, sort, archive and restore contacts and companies, then link them to deals. Company/contact renames appear on linked deals.

**This is an early local evaluation, not a production CRM.** Changes are saved only in this browser's local storage. The fictional-data screens described above run only in demo mode (`npm run dev:demo`) and are not connected to authentication or shared persistence; backups, invitations and reminders are not available yet. Use fictional data only. Values currently support whole USD amounts. Other browser tabs are not synchronized. Stale saves are rejected when another tab has changed the workspace; use one tab for editing. Existing evaluation deals remain readable without automatic name-based linking.

## Local self-hosted evaluation

With Node.js 24 and Docker Compose:

```sh
npm run setup:local
docker compose up --build -d --wait
```

Open http://localhost:3000. The stack runs the application service and PostgreSQL with private generated configuration and a restricted app database login. `docker compose run --rm owner` provisions the first account through a local masked prompt. The default build requires sign-in and stores companies and contacts in PostgreSQL per workspace, with search, sorting, pagination, archive/restore and conflict handling. Deals and pipelines also run on the server: configurable stages, per-deal currency, owners from your team, and totals shown per currency. Owners and admins invite teammates by link and manage roles under Settings. A first-run setup screen creates the owner and workspace, a getting-started checklist guides new workspaces, and contacts and companies can be imported from and exported to CSV. Reminders and reports are not available yet; the browser-local evaluation workspace is available separately in demo mode. See [self-hosting instructions and limits](docs/self-hosting.md).

## Verify and build

```sh
npm run check
npm run test:e2e
```

Browser tests use Chromium at `CHROMIUM_PATH` (default `/opt/brave-bin/brave`). Set it to your installed Chromium executable. `npm run build:all` builds the frontend and server. `npm run build` produces static files in `dist`; `npm run preview` serves the production build locally. Production hosting and secure team deployment have not been validated.

See [product direction](docs/product.md), [delivery readiness](docs/readiness.md), and [application structure](docs/architecture.md). Licensing and supported deployment environments remain undecided.

## License

CoreCRM is released under the [MIT License](LICENSE).
