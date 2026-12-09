# Security

## Reporting a problem

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Include what you found, the steps to reproduce it and the version. Do not post details in a public issue until a fix is available.

## What is in scope

Anything that lets one person read or change data they should not reach, sign in as someone else, run code on the server, or bypass the owner and admin rules. Problems that need access to the server's own files, environment or database administrator login are out of scope, because that access already means full control.

## Running it safely

- Keep `.env` private; it holds the database password and `AUTH_SECRET`.
- Use HTTPS for anything beyond your own computer (the installer's `--domain` option sets it up).
- Take backups and keep them somewhere other than the server.
- Install updates; the changelog says what each one fixes.
