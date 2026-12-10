# Changelog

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
