# Local self-hosted evaluation

This packaging runs CoreCRM and PostgreSQL on your own machine for evaluation. It is not a production deployment: there is no authentication, multi-user access, or server-side storage of CRM records. The interface uses fictional data stored locally in the browser; the application currently uses PostgreSQL only for the readiness check.

Install Node.js 24 and Docker with Compose, then run from the repository root:

```sh
npm run setup:local
docker compose up --build -d --wait
```

Open http://127.0.0.1:3000. To use another local port, set `CORECRM_PORT` in `.env` before starting. The application binds to loopback only; PostgreSQL is not published to the host.

Setup creates `.env` with a random PostgreSQL password and does not replace an existing file. Keep the file private and retain it with your installation. `POSTGRES_PASSWORD` must be a nonempty hexadecimal token: it is also embedded in the database URL, and arbitrary characters may require URL encoding. Changing the password in `.env` after PostgreSQL initializes does not change the existing database password.

The health endpoints are http://127.0.0.1:3000/api/health/live for process liveness and http://127.0.0.1:3000/api/health/ready for database connectivity and required bootstrap tables. Readiness returns HTTP 503 when PostgreSQL or required tables are unavailable. A missing frontend build prevents server startup with an actionable error. Use the configured port if changed.

PostgreSQL data lives in the named `postgres-data` Docker volume. On first initialization of a fresh PostgreSQL volume, the database runs `server/schema.sql`. Editing that file affects fresh volumes only; existing databases are not automatically changed, reset, or updated. There are no versioned migrations yet. Use a separate Compose project and volume for schema testing.

To make a logical database backup, run:

```sh
docker compose exec -T db pg_dump -U corecrm corecrm > corecrm-backup.sql
```

Store backups securely and separately from the host. This backup does not include browser-local CRM records. Stop the containers with `docker compose down`; keep the volume to preserve database data. Backup and restore procedures have not yet been validated for a production deployment.

## Database verification

With the evaluation stack running, `npm run test:db` exercises bootstrap constraints and rolls back its fixtures. `npm run test:db:concurrency` checks conflicting writes using two database connections, then removes only its own generated fixtures. Run these against a disposable development installation. The application record screens are not yet connected to those tables.
