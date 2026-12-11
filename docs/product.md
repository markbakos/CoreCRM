# Product direction

CoreCRM is intended for companies and sales teams that want an approachable CRM they can deploy and control themselves. The name is confirmed; this page states what it is for and where it is going.

## Ownership and operation

Companies should control their installation, customer data, configuration, backups, and upgrade timing. Core workflows should not depend on a mandatory central CoreCRM service. Deployment, recovery, and ongoing maintenance should be understandable to the installation owner. CoreCRM is released under the MIT License. Supported ways to run it are your own computer, your own server with your own domain, a hosting platform such as Render or Railway, or a single-user browser-only edition; see [deploy](deploy.md).

## Intended users and product model

The initial audience under consideration is small sales teams in agencies, consultancies, startups, and B2B services. The product direction is a focused sales CRM rather than an ERP, marketing platform, document-signing tool, or generic database builder.

The model is open source under the MIT License, with core features available publicly and no artificial seat or record restrictions. Support terms are undecided. Infrastructure and maintenance may cost money; free production hosting is not guaranteed.

## Core workflows

- Sign in securely, recover access, invite colleagues, and manage team permissions.
- Maintain shared company and contact records, their relationships, searchable lists, and archived records.
- Track deals through configurable sales pipelines, record wins and losses, reopen deals, and retain meaningful change history on each record.
- Assign follow-up tasks, record notes and interactions, and see overdue work and the next action for a deal.
- Receive private reminders and notifications, with understandable behavior when the installation is unavailable.
- Understand pipeline value and sales outcomes using clearly defined date ranges and currencies.
- Import existing customer records with preview, validation, duplicate handling, and recoverable row errors; export records and relationships for ownership and continuity.
- Configure the workspace, team, pipelines, and operational settings.

## What is included

Included: secure sign-in, teams with roles and invitation links, shared companies and contacts, configurable pipelines with per-deal currency, CSV import and export, first-run setup, and installation on a computer, a server or a hosting platform. Not included: reports. Reminders, notifications, calendar views, recurring tasks and optional email are included; see [notifications](notifications.md). Currency is set per workspace and per deal, and totals are never combined across currencies.

Also included: custom fields on companies, contacts and deals, tags, saved filters and views, bulk changes, duplicate warnings with field-by-field merge and undo, several emails and phones per contact, and moving a workspace from the browser edition to a server. Next candidates: external integrations and reports. Attachments, offline editing, advanced record permissions, and automatic provisioning need separate evaluation rather than an assumed commitment.

## Experience and correctness

Daily workflows should work on desktop and smaller screens, with keyboard access and accessible forms and dialogs. Loading, empty, failure, and permission states must be understandable. Failed saves should preserve edits; concurrent changes should not silently overwrite another person's work. Drag interactions need keyboard alternatives.

Shared records require reliable authorization and isolation between organizations wherever an installation supports them. Removed members should lose access promptly. Privileged actions must preserve ownership and business history.

Reports must distinguish missing amounts from zero, explain their time and archive scope, and avoid combining currencies without an explicit conversion policy. Imports must not silently join ambiguous records or duplicate successful work on retry. Archiving and deliberate permanent deletion need distinct behavior.

## Scalability

Growth in records, users, and workflows should remain practical without unnecessary complexity. Evaluate bounded data access, concurrent updates, reporting, and background work with representative workloads. Define and measure capacity and latency targets before publishing guarantees. Extensibility should follow demonstrated product needs while preserving clean boundaries.
