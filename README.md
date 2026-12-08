# CoreCRM

A CRM for companies that want to deploy, operate, and own their customer relationships and data.

## Run locally

Requires Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The initial evaluation workspace contains fictional deals. Create and edit deals, change stage and owner, add next actions and notes, search/filter, switch between board and table, and inspect current deal values by stage.

**This is an early local evaluation, not a production CRM.** Changes are saved only in this browser's local storage. There is no authentication, shared backend, backup, invitation flow, or reminder delivery yet. Use fictional data only. Values currently support whole USD amounts. Other browser tabs are not synchronized; use one tab for editing.

## Verify and build

```sh
npm run check
npm run test:e2e
```

Browser tests use Chromium at `CHROMIUM_PATH` (default `/opt/brave-bin/brave`). Set it to your installed Chromium executable. `npm run build` produces static files in `dist`; `npm run preview` serves the production build locally. Production hosting and secure team deployment have not been validated.

See [product direction](docs/product.md), [delivery readiness](docs/readiness.md), and [application structure](docs/architecture.md). Licensing and supported deployment environments remain undecided.
