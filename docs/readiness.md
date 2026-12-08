# Delivery readiness

CoreCRM currently provides a local evaluation workspace for deal management and pipeline insights. A secure shared CRM and supported deployment are not implemented. The following remain release acceptance outcomes, not a production-readiness claim.

## Before a usable release

- An owner can install the application from documented instructions, establish secure initial access, invite a colleague, and complete a daily CRM workflow with persisted data.
- Team permissions hold at the data boundary, including attempts to access another organization's records, elevate privileges, reuse invitations, or access another person's notifications.
- Contacts, companies, deals, tasks, and history remain consistent through failures, retries, concurrent edits, archival, and membership changes.
- Reminder behavior is verified through rescheduling, completion, duplicate processing, and downtime recovery; any uptime dependency is disclosed.
- Reports match known fixtures for outcomes, reopened deals, missing amounts, currencies, and timezone boundaries.
- Imports expose actionable row errors and safe retries. Exports preserve supported relationships, exclude credentials, and handle spreadsheet formula injection safely.
- Backups and restoration are rehearsed with fictional data. Owners understand the difference between a record export and a complete recoverable installation.
- Supported deployment paths, upgrade compatibility, recovery, and operational limitations are documented and exercised.
- Keyboard, mobile, accessibility, representative load, and security checks have recorded results. Known limitations are explicit.

## Choices still open

The first-release feature subset, license, supported deployment environments, identity and recovery model, money and currency policy, export limits and consistency, retention and permanent deletion policy, and measured capacity targets need resolution during development. Technology and architecture have not been selected.

No setup commands, hosting guarantees, release date, or performance figures are published before they are verified.
