# Install and deploy CoreCRM

This guide takes you from nothing to a working, signed-in CoreCRM. Pick one path. Every step says what to run and what you should see, so it can be followed by a person or by an assistant working through a terminal.

CoreCRM is one web application plus a PostgreSQL database. You own both. Your data never leaves the database you create.

## Start here

| I want to...                             | Do this                                                                                                                                                                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Try it right now, nothing to install** | Open the browser edition (see [E](#e-this-browser-only)). Your data stays in your browser.                                                                                                                                                                          |
| **Run it on my computer**                | Install [Docker](https://docs.docker.com/get-docker/), then run `curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh \| bash` and open the address it prints.                                                                            |
| **Put it online on my own domain**       | Create a small Ubuntu server and paste [`deploy/cloud-init.yaml`](../deploy/cloud-init.yaml) into its "User data" box after editing two values, or run the same one-liner with `--domain crm.example.com` on the server. See [B](#b-a-server-with-your-own-domain). |
| **Use a hosting platform**               | [Deploy to Render](https://render.com/deploy?repo=https://github.com/markbakos/CoreCRM), or follow [C](#c-render) or [D](#d-railway).                                                                                                                               |

### For an assistant doing this for someone

Work through these in order. Each step has a check; stop and report the exact output if a check fails.

1. Preflight, which changes nothing: `curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh | bash -s -- --check` (add `--domain crm.example.com` when deploying online). Expect the last line `CORECRM_STATUS=ready-to-install`. Any `FAIL` line says what to fix.
2. Install: run the same command without `--check`. Add `--setup-code <8+ letters or digits>` to choose the code yourself instead of reading a generated one. Expect these last lines: `CORECRM_STATUS=running`, `CORECRM_URL=<address>`, `CORECRM_SETUP_CODE=<code or none>`.
3. Online only: make sure the domain's DNS `A` record points at the server and ports 80 and 443 are reachable from the internet. HTTPS is issued automatically within a minute or two.
4. Verify: `curl -s <CORECRM_URL>/api/health/ready` must return `{"status":"ready","database":"connected","setup":"pending"}`.
5. Hand over to the person: give them `CORECRM_URL` and the setup code. They open the address and create the owner account and workspace. Do not choose their password for them. Afterwards the same health check returns `"setup":"complete"`.
6. Give them the location of the backup command (`./backup.sh` in the install folder, `~/corecrm` by default) and tell them to keep `.env` in that folder private.

The installer is safe to repeat. If it fails, the log it prints says why; the table at the end of this guide lists the common causes.

## Choose a path

| Path                                                                 | Good for                                        | Needs                                                              | Cost                                      |
| -------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------- |
| [A. Your own computer](#a-your-own-computer)                         | Trying it, or a single machine you keep running | Docker                                                             | Free                                      |
| [B. A server with your own domain](#b-a-server-with-your-own-domain) | A team using it every day, HTTPS on your domain | A small Linux server (1 GB RAM or more) with Docker, a domain name | The server, usually a few dollars a month |
| [C. Render](#c-render)                                               | No server to look after                         | A Render account and this repository on GitHub                     | Render's web service and database plans   |
| [D. Railway](#d-railway)                                             | Same, on Railway                                | A Railway account and this repository on GitHub                    | Railway usage pricing                     |
| [E. This browser only](#e-this-browser-only)                         | One person, no server, no database              | Any static web host, or none                                       | Free                                      |

The installer commands above work once this repository is public and its container image is published (see the notes for maintainers below). Prices change; check each provider's pricing page. Paths C and D depend on hosted services, and the files for them have not been run against live accounts in this repository's own testing, so read the notes in each section. Paths A and B run the same containers and were tested end to end.

## A. Your own computer

You need Docker with Compose v2 ([install Docker](https://docs.docker.com/get-docker/)). Either run the installer straight from the web:

```sh
curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh | bash
```

which puts everything in `~/corecrm` (set `CORECRM_DIR` to choose another folder), or, from a copy of this repository, build from source:

```sh
./install.sh
```

Expected: after a few minutes the last lines read `CoreCRM is running at: http://localhost:3000` and, on a new install, `Open it to finish setup. Setup code: xxxx-xxxx-xxxx`.

1. Open the address shown.
2. Enter the setup code, your workspace name, your name, email and a password of at least 12 characters, then choose a currency and a starting pipeline.
3. You are signed in. Create a deal, or import a spreadsheet from Import and export in the sidebar.

To use another port: `./install.sh --port 8080`. Run `./install.sh` again at any time to update and restart; your settings and data are kept.

To check from a script: `curl -s http://localhost:3000/api/health/ready` returns `{"status":"ready","database":"connected","setup":"pending"}` until the owner exists, then `"setup":"complete"`.

## B. A server with your own domain

Easiest: create an Ubuntu 24.04 server at any provider (Hetzner, DigitalOcean, Vultr, Linode, Lightsail), paste [`deploy/cloud-init.yaml`](../deploy/cloud-init.yaml) into its "User data" or "Cloud-init" box after changing the domain and the setup code in it, then do step 2 below. Docker and CoreCRM install themselves. If you can log in to the server, you can instead use the steps below.

1. Create a Linux server with a public IP address and install Docker with Compose v2.
2. In your domain's DNS settings add an `A` record (and `AAAA` if the server has IPv6) for the name you want, for example `crm.example.com`, pointing at the server's IP. Wait until it resolves: `nslookup crm.example.com`.
3. Allow inbound ports 80 and 443 in the server's firewall and your provider's network settings.
4. On the server run:

```sh
curl -fsSL https://raw.githubusercontent.com/markbakos/CoreCRM/main/install.sh | bash -s -- --domain crm.example.com
```

(or `./install.sh --domain crm.example.com` from a copy of the repository).

Expected: it ends with `CoreCRM is running at: https://crm.example.com` and the setup code. The first HTTPS certificate is requested automatically as soon as the domain points at the server; allow a minute. Then open the address and finish setup as in path A.

If the page does not load over HTTPS, check in this order: the DNS record points at this server; ports 80 and 443 are open; `docker compose -f compose.yaml -f compose.domain.yaml logs proxy` shows certificate messages.

## C. Render

1. Put this repository on GitHub (a private repository is fine).
2. In Render choose New, then Blueprint, select the repository, and approve the plan. `render.yaml` creates the web service and a PostgreSQL database and links them. `AUTH_SECRET` is generated for you.
3. When the deploy is live, open the service's address, read the setup code from the service's Logs page (the line starting `Open that address to finish setup`), and finish setup.
4. For your own domain, add it under the service's Custom Domains, set the DNS record Render shows, then set the environment variable `APP_ORIGIN` to `https://your-domain` and redeploy. Sign-in fails if `APP_ORIGIN` does not match the address in the browser.

Notes: the app needs a database login that is allowed to create one extra restricted login. The database owner login Render provides is expected to be able to, but if the logs say it cannot, create the restricted login yourself and set `DATABASE_URL` instead (see [self-hosting.md](self-hosting.md)). Check the plan names in `render.yaml` against Render's current plans.

## D. Railway

1. Put this repository on GitHub and create a Railway project from it. Railway builds the `Dockerfile`.
2. Add a PostgreSQL database to the project.
3. On the app service set the variables `DATABASE_ADMIN_URL` to the database's connection URL (use Railway's variable reference to the Postgres service) and `AUTH_SECRET` to a long random value (for example the output of `openssl rand -hex 32`).
4. Under Networking generate a public domain. Railway announces it to the app automatically. For your own domain, add it there and set `APP_ORIGIN` to `https://your-domain`.
5. Read the setup code from the deployment logs and finish setup.

## E. This browser only

A single-user edition that needs no server and no database. It is the same application, with an in-browser PostgreSQL stored in the browser's own storage. There are no accounts, no teammates and no invitations, and the data exists only in that browser on that device.

```sh
npm ci
npm run build:local
```

This creates a static site in `dist-local/`. Upload that folder to any static host (GitHub Pages, Netlify, Cloudflare Pages, an S3 bucket, a plain web server), under any path. To try it on your own computer: `npx vite preview --outDir dist-local --mode browser`. Opening the files straight from disk does not work because browsers block the database engine there.

On Vercel or Netlify, import the repository and set the build command to `npm run build:local` and the output directory to `dist-local`. This is only for the browser edition: the shared server edition needs a long-running process and a database, which those platforms' functions are not built for, so use a server, Render, Railway or a similar host for it.

Open the site, name your workspace and start. The first load downloads about 5 MB (compressed) for the database engine, then it is cached.

Things to know: clearing site data, a private window or another browser means starting empty, so use Import and export, then Download a full backup, now and then. Only one tab can use the data at a time; a second tab shows a notice. To move to a shared server later, download companies and contacts as CSV from Import and export and import them on the server.

## After it is running

- **Add people:** Settings, then Team, then Create invitation link. Send the link privately; it works once for the invited email address.
- **Back up:** on paths A and B run `./backup.sh`. It writes a file in `backups/`. Copy it off the machine regularly. On Render and Railway use the platform's database backups as well.
- **Restore:** `./restore.sh backups/<file>` after confirming. This replaces all current data. To move to a new machine, install there first, then restore.
- **Lost password:** an owner can reset a password from the host with `docker compose stop app`, `docker compose run --rm owner --recover`, `docker compose up -d app`.
- **Email is optional.** Nothing needs it. To send invitations and reminders by email, see [Email](email.md): it takes two lines in `.env` or a form in Settings.
- **Keep private:** `.env` holds your database password and `AUTH_SECRET`. Anyone with them can read your data. Do not commit it.

## Updating

1. Take a backup with `./backup.sh`.
2. Run the installer again (the same command you used first). It downloads the newest image, or rebuilds when run from a clone, and restarts the application.
3. If the new version changes the database layout, it upgrades the database itself the first time it starts and logs `Upgraded the database to version N.` An upgrade that fails is undone completely and the application stays on the old data; restore the backup if you need to roll back. The changelog lists what each version changes.

On Render and Railway, deploy the new version from the platform and take its database backup first. The browser-only edition upgrades its own saved data when it opens.

## When something is wrong

| You see                                                | Likely cause and fix                                                                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `Docker is not installed` / `not running`              | Install or start Docker, then run `./install.sh` again.                                                                                   |
| `CoreCRM did not become healthy`                       | The log printed above it shows why. Most often the database is still starting; run the script again.                                      |
| Sign-in does nothing or says the origin is not allowed | `APP_ORIGIN` does not exactly match the address in the browser (scheme, host and port). Fix it in `.env` and run `./install.sh` again.    |
| `The database already contains other tables`           | CoreCRM was pointed at a database used by something else. Give it an empty database.                                                      |
| `cannot create the restricted application login`       | The database login you supplied lacks permission to create roles. Use the database owner, or set `DATABASE_URL` with a login you created. |
| Setup form asks for a code you do not have             | `docker compose logs app` and look for `Setup code`, or read your host's logs.                                                            |
| HTTPS certificate not issued                           | DNS not pointing at the server yet, or ports 80 or 443 blocked.                                                                           |

## Notes for maintainers

- `.github/workflows/publish-image.yml` builds and publishes the container image to `ghcr.io/<owner>/corecrm` on every push to `main` and on version tags (`v1.0.0` publishes the `1.0.0` image). After the first run, open the package's settings on GitHub and make it public so installs can download it without signing in.
- `.github/workflows/browser-edition.yml` publishes the browser-only edition to GitHub Pages. On a fork, turn it on once: Settings, Pages, Source: GitHub Actions, then add a repository variable named `ENABLE_PAGES` with the value `true`. Until then the workflow is skipped.
- The installer downloads its files from `https://raw.githubusercontent.com/markbakos/CoreCRM/main`. For a fork, set `CORECRM_RAW` to your own raw address and `CORECRM_IMAGE` to your image.
