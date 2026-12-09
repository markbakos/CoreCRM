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

## Install

With Docker and Docker Compose:

```sh
./install.sh
```

It creates private settings, starts CoreCRM and PostgreSQL, and prints the address and a setup code. Open the address, enter the code and create your workspace in the browser. Use `./install.sh --domain crm.example.com` on a server for automatic HTTPS on your own domain. Guides for a server, Render and Railway, backups and troubleshooting are in [docs/deploy.md](docs/deploy.md); how the application behaves is in [docs/self-hosting.md](docs/self-hosting.md).

No server at all? `npm run build:local` produces a static, single-user edition that keeps its data in your browser, described in the deploy guide.

Deals and pipelines run on the server with configurable stages, per-deal currency, owners from your team and totals shown per currency. Owners and admins invite teammates by link and manage roles under Settings. A first-run setup screen creates the owner and workspace, a getting-started checklist guides new workspaces, and contacts and companies can be imported from and exported to CSV. Reminders and reports are not available yet; the browser-local evaluation workspace is available separately in demo mode.

## Verify and build

```sh
npm run check
npm run test:e2e
```

Browser tests use Chromium at `CHROMIUM_PATH` (default `/opt/brave-bin/brave`). Set it to your installed Chromium executable. `npm run build:all` builds the frontend and server. `npm run build` produces static files in `dist`; `npm run preview` serves the production build locally. Production hosting and secure team deployment have not been validated.

See [product direction](docs/product.md), [delivery readiness](docs/readiness.md), and [application structure](docs/architecture.md). Licensing and supported deployment environments remain undecided.

## License

CoreCRM is released under the [MIT License](LICENSE).
