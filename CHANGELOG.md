# Changelog

## Unreleased - Open platform

An API, webhooks and an audit log, so other programs can work with your data safely. The upgrade is automatic (database version 5); take a backup first.

- **API keys:** owners and admins make keys in Settings, Developers: a name, read only, read and write or chosen by kind of data, a ceiling on the role it acts as, and an expiry (one year by default). The key is shown once and only a fingerprint is stored. A key acts as the person who made it and stops when they lose access; its changes show in the timeline and audit log by key name.
- **Public API (preview):** companies, contacts, deals, tasks, notes, tags, pipelines, custom fields, saved views, activity, My day, the calendar, search and filtered record queries under `/api/v1`. Partial updates, `ETag` and `If-Match`, `Idempotency-Key` for safe retries, `fields=` selection, per-key rate limits, and responses that carry only declared fields. An OpenAPI description and a reference page are served at `/api/v1/openapi.json` and `/api/v1/docs`. See [API](docs/api.md).
- **Webhooks:** a signed message to an address of your choice when something changes, queued with the change, retried with growing waits, resendable from a delivery log, with a test button. Addresses on private networks are refused. See [webhooks](docs/webhooks.md).
- **Audit log:** who made or revoked keys, changed webhooks, roles, invitations, workspace and email settings, and exported data, with filters and a spreadsheet download. Kept 400 days. See [security](docs/security.md).
- **Assistant connector (MCP):** a key can also be used by an AI assistant at `/mcp`: one tool per API route, reference data and single records as resources, and ready-made prompts, all limited by the key's access, with results marked as data so text inside records is not taken as instructions.
- **Approval for assistants:** a key can be set so its changes wait as suggestions. People approve (optionally after editing) or reject them in Suggestions, which shows what would change; an approved change is made as that key and recorded in the audit log with who approved it.
- **Examples:** runnable curl, Node and Python programs and a webhook signature checker in `examples`, checked against the server in tests, and guides for [assistants](docs/mcp.md) and [other tools](docs/integrations.md).
- **Fixes:** the settings tabs no longer collapse when the section below is tall. Creating a deal, company, contact or task needs only its essential fields.

## 1.3.0 - Stay in the loop

Reminders, notifications, a calendar and optional email. The upgrade is automatic (database version 4); take a backup first.

- **Background jobs:** the server now works through a queue of background jobs stored in the database. Jobs survive restarts, retry with increasing waits, and cannot run twice at once, even with several servers. Owners and admins can list, retry and cancel their workspace's jobs. Reminders, email and notifications in this release run on it. The upgrade is automatic (database version 4).
- **Email, optional:** CoreCRM works without it. To send mail, an owner or admin fills in Settings, Email (with a one-click test), or the server operator sets `SMTP_URL` and `MAIL_FROM`. Saved passwords are encrypted, failures come back as plain advice, and mail goes through the job queue with a log and an hourly cap. Invitations are emailed as well as shown as a link, and the sign-in page offers a password reset by email. See [Email](docs/email.md).
- **Notifications:** an inbox per person with unread counts and live updates, choices per kind of notice (in the app, by email when email is on), and quiet hours that hold emails until they end. You are told when a task is given to you and when someone you invited joins.
- **Reminders and repeating tasks:** remind me 0 minutes, 15 minutes, an hour or a day before a task is due, snooze it, and repeat it daily, weekly on chosen days, or monthly by date or weekday, ending never, after a count or on a date. Finishing a repeating task late skips the dates that have passed.
- **Stalled deals and daily digest:** set "stalled after N days" on a pipeline and the owner is told once when a deal with no activity and no planned task goes quiet. An opt-in morning email lists what is overdue, due today and stalled, and is skipped when empty.
- **Mentions and watching:** mention teammates in a note and they are notified once, even if you edit the note; follow a company, contact or deal to hear when someone else adds a note, moves it or changes its owner.
- **Calendar feed:** a calendar view of tasks and expected deal close dates and a private subscription link for Google, Apple or Outlook calendars. The link is shown once, replaceable and removable, and shows only your own tasks and deals.
- **Large imports (API only):** files of more than 10,000 rows (up to 100,000) can be uploaded in parts and imported in the background with progress and a row-numbered report. A stopped server carries on where it left off, and an import can be cancelled; what was already imported stays. The Import page in the app still takes 10,000 rows at a time.
- **Push notifications and installable app:** phones and browsers can subscribe to push (needs the site to be served over HTTPS), reminders and mentions are pushed by default and every kind is switchable. CoreCRM can be installed to a home screen. Keys are made automatically and kept encrypted.
- **Notifications page:** a Notifications link in the sidebar with an unread count that updates live, an inbox that opens the record a notice is about, mark one or all as read, and settings for what reaches you in the app, by email and by push, plus quiet hours, a morning summary and your own time zone.
- **Health page:** owners and admins see in Settings whether background work is running, failed jobs and why, recent email results and the nightly data check.
- **Calendar page:** a month grid of your tasks and deals' expected close dates (or everyone's), moved around with the arrow keys, Page Up and Page Down. Pick a day to see its tasks, mark them done or move them to another date, and create a private link to see them in your own calendar app.
- **Reminders and repeats in the task editor:** choose when to be reminded (at the due time, 15 minutes, an hour or a day before), make a task repeat every N days, weeks (on chosen days) or months (by date or weekday) until a count or date, and snooze a reminder for an hour, until tomorrow or until next week.
- **Follow records and mention people:** a Follow button on a record's activity tells you about changes, tasks and notes; pick someone from "Mention…" in a note to notify them.
- **Reminders in the browser-only edition:** with no background worker, a task's reminder shows as a message while the tab is open (checked every half minute and when you come back to the tab), once per reminder, with a one-hour snooze.
- **Stalled deals setting:** Settings, then Pipelines, has "Flag deals with no activity after (days)"; the owner of a stalled open deal with no upcoming task is told once.
- **Documentation:** a guide to reminders, notifications, push and the calendar link, and the email guide covers what email is used for.

## 1.2.0

Fit your business.

- **Custom fields:** add text, long text, number, money, date, yes/no, choice, multiple choice, link, email, phone and person fields to companies, contacts and deals in Settings, Fields. Reorder, rename and archive them; archived fields keep their values. Up to two fields can be pinned to deal cards.
- **Tags:** coloured labels on companies, contacts and deals, created as you type.
- **Filters and views:** on the company, contact and deal lists, build nested all/any filters on any field, sort from the column headers, choose columns, and save the result as a personal or shared view with an optional default.
- **Bulk changes:** select rows, or everything that matches the filter, to archive, restore, add or remove a tag, or set a field on companies and contacts, plus change owner and move to a stage on deals. Undo is offered where a change can be reversed.
- **Duplicates:** a warning while typing a record that looks like an existing one, a Duplicates page that groups likely matches, and a field-by-field merge. A merge moves tasks, notes, deals and history to the survivor and can be undone for 7 days.
- **Emails and phones:** a contact can carry extra emails and phones; duplicate checks and import matching use all of them.
- **Import:** custom field and extra email columns, a mode for adding only, updating only or both, a check before importing that lists what would happen to every row, and files up to 10,000 rows and 10 MB.
- **Tags:** Settings, Fields and tags also renames, recolours, merges and deletes tags. A field can have a default value, and CSV export includes custom fields, tags and extra emails.
- **Moving to a server:** a workspace file from the browser edition can be loaded into an empty server workspace by an owner or admin.
- **Upgrading:** automatic. Take a backup first; the new tables and indexes are added to your existing database.
- **Known limits:** see [limits](docs/limits.md): no column resizing or inline editing yet, offset paging on very large lists, and no filter on a linked record.

## 1.1.0

My day.

- **Tasks:** a task has a title, an optional due date and time, and one assignee. It can belong to a company, contact or deal, or to nobody. Complete, reopen and archive with Undo.
- **My day:** the new first page. It lists your open tasks as overdue, today, the next seven days and later, deals with no next step, and recent changes by teammates.
- **Timeline:** an Activity tab on every company, contact and deal with notes, calls and meetings, pinned notes, editing your own notes (admins may edit any), and an automatic history of creation, archiving, stage and owner and value changes, and tasks.
- **Search:** Ctrl+K (Cmd+K) searches companies, contacts, deals, tasks and notes by any part of their text and offers quick actions.
- **Deals:** an expected close date, a reason when a deal is won or lost (a list you set in Settings, or free text), and the next task on the card in place of the old next action. Archiving and stage moves can be undone.
- **Settings:** a workspace time zone and the list of close reasons.
- **Upgrading:** automatic. Each open deal's next action becomes a task assigned to its owner, and the old field is removed.

## 1.0.0

First release.

- **Pipeline:** board and table views, several pipelines with configurable stages, an amount and currency per deal, owners, next actions and notes, drag and keyboard moves, and a Stages filter to show or hide any combination of stages.
- **Companies and contacts:** search, sort, archive and restore, links to companies and deals, and conflict detection so edits are never silently overwritten.
- **Team:** owner, admin and member roles, single-use invitation links, removal with deal reassignment, and ownership transfer.
- **Getting started:** first-run setup, a checklist that follows what you have created, and a welcome for invited members.
- **Your data:** CSV import with column matching, preview and duplicate handling, and CSV export.
- **Where it runs:** your computer, your own server with HTTPS on your domain, Render or Railway, or the single-user browser edition with no server.
- **Operations:** one-command installer, backup and restore scripts, container image, health endpoints, and automatic database upgrades through versioned migrations.
