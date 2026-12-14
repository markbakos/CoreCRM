# CoreCRM

[![Check](https://github.com/markbakos/CoreCRM/actions/workflows/check.yml/badge.svg)](https://github.com/markbakos/CoreCRM/actions/workflows/check.yml) [![Release](https://img.shields.io/github/v/release/markbakos/CoreCRM)](https://github.com/markbakos/CoreCRM/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A CRM for companies that want to deploy, operate and own their customer relationships and data. Open source under the MIT License.

**Try it now, nothing to install:** [markbakos.github.io/CoreCRM](https://markbakos.github.io/CoreCRM/) runs the single-user browser edition and keeps your data in your browser.

## What it does

- **Pipeline:** deals on a drag-and-drop board or table, with configurable stages and several pipelines, an amount and currency per deal (totals are shown per currency, never mixed), owners from your team, an expected close date and the reason a deal was won or lost, and keyboard-accessible moves with Undo.
- **My day:** your tasks grouped as overdue, today and the next seven days, deals that have no next step, and what teammates changed. Tasks belong to a company, contact or deal, and a deal's card shows its next task.
- **Timeline and search:** notes, calls and meetings on every record with a history of changes, and a Ctrl+K (Cmd+K) palette that finds records, tasks and notes and jumps to Settings or other pages.
- **Companies and contacts:** search, sort, archive and restore, link contacts to companies and deals, with conflict detection so one person's edit never silently overwrites another's.
- **Fit your business:** custom fields and tags on companies, contacts and deals, saved filters and views, bulk changes, duplicate warnings with field-by-field merge and undo, several emails and phones per contact, and a workspace file to move from the browser edition to a server.
- **Team:** owner, admin and member roles, single-use invitation links, removal with deal reassignment, ownership transfer.
- **Getting started:** a first-run setup screen, a checklist that follows what you have actually created, and a short welcome for invited members.
- **Your data in and out:** CSV import with column matching, a preview, duplicate handling and a downloadable list of rows that were left out; CSV export of companies and contacts.
- **Where it runs:** on your computer, on your own server with your own domain, on a hosting platform, or as a single-user edition that needs no server and keeps data in your browser.

Also included: reminders, repeating tasks, notifications (in the app, optional email and push), following records, mentions and a calendar. Not included: reports. See [limits](docs/limits.md) for the full picture.

Upgrades are automatic: a new version brings an existing database forward the first time it starts. Take a backup first.

## Install

Pick the easiest for you; details and troubleshooting are in [docs/deploy.md](docs/deploy.md).

- **Try it with nothing to install:** open the [browser edition](https://markbakos.github.io/CoreCRM/); everything stays in your browser. `npm run local` runs it from a copy of this repository.
- **On your computer** (needs Docker): `curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh | bash`. It prints the address and a setup code; open the address, enter the code and create your workspace.
- **Online on your own domain:** create a small Ubuntu server and paste [deploy/cloud-init.yaml](deploy/cloud-init.yaml) into its user-data box, or run the same command with `--domain crm.example.com` on the server. HTTPS is automatic.
- **On Render:** [Deploy to Render](https://render.com/deploy?repo=https://github.com/markbakos/CoreCRM).
- **From source:** `./install.sh` in a copy of the repository builds and starts everything.

The installer is safe to run again, ends with machine-readable `CORECRM_STATUS`, `CORECRM_URL` and `CORECRM_SETUP_CODE` lines, and the deploy guide has a step by step section written for an assistant doing the install. How the application behaves is in [docs/self-hosting.md](docs/self-hosting.md).

## Develop

Requires Node.js 22.12 or newer and npm (the container image uses Node 24).

```sh
npm ci
npm run dev:local     # browser-only edition, no database or server needed
```

To work on the shared edition, start PostgreSQL with an empty database, then:

```sh
npm run server:build
DATABASE_ADMIN_URL=postgres://user:password@127.0.0.1:5432/corecrm \
  AUTH_SECRET=$(openssl rand -hex 32) APP_ORIGIN=http://127.0.0.1:5173 npm start
npm run dev           # in another terminal; proxies /api to the server on port 3000
```

The server prepares the empty database itself and prints a setup code. Editing `server/schema.sql` affects only new databases; reset your development database to apply a change.

## Verify and build

```sh
npm run check         # formatting, types, unit tests, both frontend builds and the server build
```

Integration and browser suites need a throwaway PostgreSQL that can create databases and roles, supplied as `DATABASE_URL` (for example a disposable container), and a built server (`npm run build:all`). Browser tests use Chromium at `CHROMIUM_PATH` (default `/opt/brave-bin/brave`). Each suite creates and removes its own temporary database.

| Command                                                                             | Covers                                                           |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `npm run test:db:identity`                                                          | sign-in, sessions, restricted database login, recovery           |
| `npm run test:db:records`                                                           | company and contact API, scoping, conflicts, replays             |
| `npm run test:db:deals`                                                             | pipelines, deals, currency, ordering, roles                      |
| `npm run test:db:team`                                                              | invitations, roles, removal, ownership transfer                  |
| `npm run test:db:setup`, `test:db:bootstrap`                                        | first-run setup rules, automatic database preparation            |
| `npm run test:db:imports`, `test:db:import-modes`                                   | CSV import and export rules, update modes                        |
| `npm run test:db:fields`, `test:db:views`, `test:db:merge`, `test:db:transfer`      | custom fields and tags, filters and views, merge, workspace file |
| `npm run test:db:tasks`, `test:db:upgrade`                                          | tasks and timeline, upgrading an older database                  |
| `npm run test:lists`, `test:merge-ui`, `test:transfer-ui`, `test:tasks`             | lists, merge and workspace file screens, tasks                   |
| `npm run test:signed-in`, `test:pipeline`, `test:team`, `test:setup`, `test:import` | the matching screens in a real browser                           |
| `npm run test:local`                                                                | the browser-only edition, built with `npm run build:local`       |

`npm run build:all` builds the frontend and server, `npm run build:local` builds the static browser-only edition into `dist-local`.

## More

- [Install and deploy guide](docs/deploy.md), including backups, upgrades and troubleshooting
- [Email setup](docs/email.md): optional, two lines or one settings form
- [Reminders, notifications and calendar](docs/notifications.md)
- [API](docs/api.md) (keys, permissions, partial updates, retries), [webhooks](docs/webhooks.md) [assistant connector](docs/mcp.md), [integration examples](docs/integrations.md) and the [security model](docs/security.md) of all of them
- [How it behaves when running](docs/self-hosting.md): configuration, health checks, roles, invitations, import and export
- [Product direction](docs/product.md), [limits and what to know](docs/limits.md), [security reporting](SECURITY.md), the [changelog](CHANGELOG.md) and [application structure](docs/architecture.md)

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md) and [SUPPORT.md](SUPPORT.md).

## License

CoreCRM is released under the [MIT License](LICENSE).
