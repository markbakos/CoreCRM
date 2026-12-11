# Contributing to CoreCRM

Thanks for helping. This page covers how to set up, what a good change looks like, and how it gets reviewed. By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Ways to help

- **Report a bug** or **suggest a feature** with an [issue](https://github.com/markbakos/CoreCRM/issues/new/choose). Search first; add steps, what you expected and what happened.
- **Improve the docs.** Fixes to [docs](docs) and the README are welcome and need no discussion.
- **Send code.** For anything bigger than a small fix, open an issue first so we can agree on the approach before you spend time on it. Then follow [Branches, commits and pull requests](#branches-commits-and-pull-requests).

## Set up

Requires Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev:local   # the browser edition: no database or server needed
```

To work on the shared (server) edition, see [Develop in the README](README.md#develop). Integration and browser suites need a throwaway PostgreSQL that can create databases and roles, supplied as `DATABASE_URL`, plus a built server (`npm run build:all`). Browser tests use Chromium at `CHROMIUM_PATH`.

## Before you open a pull request

```sh
npm run format   # Prettier
npm run check    # format, types, unit tests, and every build
```

Then run the suites that cover what you touched (the table under [Verify and build](README.md#verify-and-build) lists them). Continuous integration runs all of them on every pull request.

A good pull request:

- **Does one thing** and is small enough to review in one sitting.
- **Has tests** for behaviour it adds or changes: a unit test beside the code, an API test in `scripts/test-*.mjs`, or a browser test, whichever is the smallest that proves it.
- **Keeps both editions working.** The same route code runs on the server and in the browser; do not add anything that only works with a full PostgreSQL unless the browser edition handles its absence.
- **Updates the docs** when behaviour, limits, configuration or commands change, and adds a line to the [changelog](CHANGELOG.md) under the next version for anything a user would notice.
- **Preserves data.** Never drop or rewrite customer data silently; archive instead of delete, and keep history.

## Code conventions

- TypeScript is strict. Avoid `any`; validate untrusted input (requests, files, imported rows) with zod at the boundary.
- **Frontend:** features live in `src/features/<name>` and expose a deliberate `index.ts`; other features import only from it, and features must not import each other in a cycle. `src/shared` never imports a feature. Derive values instead of copying them into state, use effects only to sync with something external, and give lists stable keys.
- **UI:** read [docs/design-system.md](docs/design-system.md) first. Use the tokens and the shared primitives in `src/shared/ui`; do not write raw colours or pixel values in feature code, and add a primitive rather than styling a raw element to stand in for one. Update [docs/components.md](docs/components.md) when a shared component's contract changes. Screens must work by keyboard and on a phone-sized screen.
- **Server:** every route goes through the workspace access helper, checks the role it needs, filters by workspace in SQL, and uses bound parameters only. Send a response after the transaction commits, not inside it.
- **Database:** `server/schema.sql` describes a new database and `server/migrations` upgrades an existing one; a schema change needs both, plus an upgrade test. Grant the runtime role only what it needs.

## Branches, commits and pull requests

**Branches** are cut from `main` and named `<type>/<ticket>-<short-name>`, in lowercase with hyphens:

| Type       | Use                       | Example                                                |
| ---------- | ------------------------- | ------------------------------------------------------ |
| `feature/` | new behaviour             | `feature/1.3-02-job-queue` or `feature/142-csv-export` |
| `fix/`     | a bug fix                 | `fix/187-duplicate-merge-undo`                         |
| `docs/`    | documentation only        | `docs/smtp-guides`                                     |
| `chore/`   | tooling, CI, dependencies | `chore/update-node`                                    |

The ticket is the issue number (`142`) or, for planned roadmap work, its ticket id (`1.3-02`). Leave it out only when there is none.

**Commit messages** use [Conventional Commits](https://www.conventionalcommits.org/) in the form `type: short summary`, in lowercase and the imperative, with no full stop. When the commit belongs to an issue, put its number in parentheses at the end:

```text
feat: add the job queue and worker (#142)
fix: keep a merged deal's contact on undo (#187)
docs: explain the SMTP settings
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `ci`, `chore`. Add a body, separated by a blank line, when the why is not obvious. Keep each commit to one logical change that builds and passes on its own.

**Pull requests** target `main`. Title them like a commit message, link the issue in the description (`Closes #142`), fill in the template, and keep them small. A maintainer reviews, may ask for changes, and merges once CI is green. Reviews are about the change, not the person; please be patient, this is a small project.

## Releases

Maintainers cut releases: the version in `package.json` and the [changelog](CHANGELOG.md) are updated, `main` is tagged `vX.Y.Z`, and the tag publishes the container image and a GitHub release.

## License

By contributing you agree that your contribution is released under the [MIT License](LICENSE).
