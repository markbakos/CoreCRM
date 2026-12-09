# Database migrations

`server/schema.sql` is always the complete, current schema and is what a new database is created from. It records its version in the `schema_version` table.

When a release changes the schema:

1. Add `server/migrations/NNNN-short-name.sql` (four digits, the next number after the latest one) that upgrades a database from the previous version to this one. Migrations are plain SQL (without their own `begin` or `commit`), run in one transaction, in order, exactly once.
2. Update `server/schema.sql` to the new final shape and set its `schema_version` row to `NNNN`.
3. Never edit a migration that has been released. Add a new one.

The server applies pending migrations on start when it runs with `DATABASE_ADMIN_URL`, and the browser-only edition applies them when it opens its database. A database that is newer than the running version is left alone and the server refuses to start. The unit tests check that `schema.sql` and the latest migration agree.
