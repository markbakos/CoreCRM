# Product direction

CoreCRM is intended for companies and sales teams that want an approachable CRM they can deploy and control themselves. The name is confirmed; the scope below describes product direction rather than a completed feature set or a fixed implementation design.

## Ownership and operation

Companies should control their installation, customer data, configuration, backups, and upgrade timing. Core workflows should not depend on a mandatory central CoreCRM service. Deployment, recovery, and ongoing maintenance should be understandable to the installation owner. Supported hosting options and licensing remain to be decided.

## Intended users and product model

The initial audience under consideration is small sales teams in agencies, consultancies, startups, and B2B services. The product direction is a focused sales CRM rather than an ERP, marketing platform, document-signing tool, or generic database builder.

The proposed model is open source with core features available publicly and no artificial seat or record restrictions. Licensing and support terms remain undecided. Infrastructure and maintenance may cost money; free production hosting is not guaranteed.

## Core workflows

- Sign in securely, recover access, invite colleagues, and manage team permissions.
- Maintain shared company and contact records, their relationships, searchable lists, and archived records.
- Track deals through configurable sales pipelines, record wins and losses, reopen deals, and retain meaningful change history.
- Assign follow-up tasks, record notes and interactions, and see overdue work and the next action for a deal.
- Receive private reminders and notifications, with understandable behavior when the installation is unavailable.
- Understand pipeline value and sales outcomes using clearly defined date ranges and currencies.
- Import existing customer records with preview, validation, duplicate handling, and recoverable row errors; export records and relationships for ownership and continuity.
- Configure the workspace, team, pipelines, and operational settings.

The exact first-release subset and priorities are open. Calendar views, recurring tasks, tags, custom fields, external integrations, and external email reminders are candidates for later scope. Attachments, offline editing, advanced record permissions, and automatic provisioning need separate evaluation rather than an assumed commitment.

## Experience and correctness

Daily workflows should work on desktop and smaller screens, with keyboard access and accessible forms and dialogs. Loading, empty, failure, and permission states must be understandable. Failed saves should preserve edits; concurrent changes should not silently overwrite another person's work. Drag interactions need keyboard alternatives.

Shared records require reliable authorization and isolation between organizations wherever an installation supports them. Removed members should lose access promptly. Privileged actions must preserve ownership and business history.

Reports must distinguish missing amounts from zero, explain their time and archive scope, and avoid combining currencies without an explicit conversion policy. Imports must not silently join ambiguous records or duplicate successful work on retry. Archiving and deliberate permanent deletion need distinct behavior.

## Scalability

Growth in records, users, and workflows should remain practical without unnecessary complexity. Evaluate bounded data access, concurrent updates, reporting, and background work with representative workloads. Define and measure capacity and latency targets before publishing guarantees. Extensibility should follow demonstrated product needs while preserving clean boundaries.
