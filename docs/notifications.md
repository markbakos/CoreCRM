# Reminders, notifications and calendar

Everything here works without email. Email and push add ways to reach people outside the app; the Notifications page always has the full list.

## Where notifications come from

| Kind                | When                                                    | Default reach           |
| ------------------- | ------------------------------------------------------- | ----------------------- |
| Task due            | A task's reminder time arrives                          | In the app, email, push |
| Task assigned       | Someone gives you a task                                | In the app, push        |
| Mentioned           | A note on a record names you                            | In the app, email, push |
| Stalled deal        | An open deal you own has had no activity for too long   | In the app              |
| Invitation accepted | Someone you invited joins                               | In the app              |
| Watched record      | A record you follow changes, gets a task or gets a note | In the app              |

You never hear about your own actions. Each person chooses, per kind, whether it reaches them in the app, by email and by push (**Notifications**, then **Settings** in the sidebar). Email and push are offered only when the installation can send them.

Also in those settings: **quiet hours** (messages by email or push wait until they end; the app list is not affected), an optional **morning summary** email, and **your time zone**, which decides when reminders and the summary arrive.

## Tasks: reminders, repeats and snoozing

- A task with a due date can **remind the assignee** at the due time or 15 minutes, an hour or a day before. A date without a time is due at 09:00.
- A task can **repeat** every N days, weeks (on chosen weekdays) or months (the same date or the same weekday, such as the second Tuesday), and stop never, after a number of times or on a date. Finishing it makes the next one, always for a future date. Repeat rules count in calendar days, so daylight saving never moves a task to another day.
- **Snooze** holds a reminder back for an hour, until tomorrow morning or until next week. Saving the task again clears the snooze.
- Changing the date, completing, reopening or removing a task replans or cancels its reminder; a reminder is sent once.
- Reminders are queued when a task is saved and run in the background worker, so a server that was down catches up when it starts.

## Following records and mentions

- **Follow** on a record's Activity tab notifies you about changes, new tasks and new notes there.
- **Mention…** in the note box inserts `@Name`; the person is notified only while their `@Name` is still in the text when the note is added. Only members of the workspace can be mentioned.

## Calendar

**Calendar** in the sidebar shows tasks (yours or everyone's) and the expected close dates of deals by month. Arrow keys move by day and week, Page Up and Page Down by month, and Home and End to the ends of the week. Pick a day to see its tasks and move one to another date or mark it done.

**Use it in your calendar app** creates a private link you can subscribe to from Google, Apple or Outlook calendar. It shows your open tasks and the deals you own. Anyone with the link can read them, so treat it like a password: the link is shown once, replacing it stops the old one working, and turning it off removes it. Calendar apps refresh subscribed links on their own schedule, often hours apart.

## Email

See [email.md](email.md). Without it, nothing is sent by email; everything stays in the app, and push still works.

## Push notifications

Push reaches a device even when CoreCRM is not open. It needs:

- **HTTPS.** Browsers allow push only on secure addresses (or on `localhost`). An installation on plain HTTP shows why push is unavailable instead of offering it.
- **Permission on each device.** Open **Notifications**, **Settings** and choose to turn push on for this device; the browser asks once. Each browser or phone does this itself, and can turn it off again.
- **iPhone and iPad.** Add CoreCRM to the home screen first (Share, then Add to Home Screen); Safari tabs cannot receive push.
- The server reaches the browser vendor's push service, so it needs outbound HTTPS. Push endpoints must be public https addresses; local and private addresses are refused.

The server makes its own push key the first time it is needed and stores it in the database (encrypted with a key derived from `AUTH_SECRET`). Nothing to configure. Messages carry only a title and a short line; opening them goes to the app, which checks who you are.

## The browser-only edition

It has no server, so there is no Notifications page, email, push or calendar link. A task's reminder appears as a message while the tab is open (checked every half minute and when you return to the tab), once, with a one-hour snooze. The Calendar page works.

## Background jobs

One worker handles email, reminders, the hourly stalled-deal check, the morning summary (checked every 15 minutes), nightly tidying and the nightly data check. Settings, then **Health** (owners and admins) shows whether it is running and lists failed jobs.
