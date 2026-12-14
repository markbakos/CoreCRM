# Email

Email is optional. CoreCRM works fully without it: invitations are shared as links and nothing is sent. With email set up, invitations are also sent by email, and the reminders and notifications in this release can reach people outside the app.

You can set it up in either of two ways. Use whichever suits you; you can change your mind later.

## Option 1: in the app (no restart)

Sign in as an owner or admin and open **Settings**, then **Email**. Pick your provider to fill in the server, enter your login and the sender address, save, and press **Send test email**. The test goes to your own address and tells you plainly what to fix if it fails. The password is stored encrypted with a key derived from `AUTH_SECRET` and is never shown again. If you change `AUTH_SECRET`, enter the password again.

## Option 2: one setting for the whole server

Add two lines to your `.env` (or to your hosting platform's variables) and restart:

```sh
SMTP_URL=smtp://username:password@smtp.example.com:587
MAIL_FROM="CoreCRM <crm@example.com>"
```

- `smtp://` upgrades to an encrypted connection with STARTTLS (usually port 587). Use `smtps://` for a connection that is encrypted from the start (usually port 465).
- Put special characters in the username or password in percent form: `@` becomes `%40`, `:` becomes `%3A`, `/` becomes `%2F`.
- Every workspace then sends through it, with no per-workspace setup. A workspace can still save its own settings in the app; those win for that workspace. Removing them returns it to the server's.
- If `SMTP_URL` is set but `MAIL_FROM` is missing or invalid, the server tells you at start-up instead of failing later.

## Common providers

Check your provider's page for the current values. Most need an API key or "app password" rather than your normal password.

| Provider                  | Server                              | Port and security | Username                                                                                |
| ------------------------- | ----------------------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| Gmail or Google Workspace | `smtp.gmail.com`                    | 587, STARTTLS     | your address, with an [app password](https://support.google.com/accounts/answer/185833) |
| Microsoft 365             | `smtp.office365.com`                | 587, STARTTLS     | your address (SMTP sending must be enabled for the mailbox)                             |
| Amazon SES                | `email-smtp.<region>.amazonaws.com` | 587, STARTTLS     | the SMTP credentials from the SES console                                               |
| Postmark                  | `smtp.postmarkapp.com`              | 587, STARTTLS     | your server token (as both username and password)                                       |
| Mailgun                   | `smtp.mailgun.org`                  | 587, STARTTLS     | `postmaster@your-domain`                                                                |
| Brevo                     | `smtp-relay.brevo.com`              | 587, STARTTLS     | your Brevo login                                                                        |
| Resend                    | `smtp.resend.com`                   | 465, SSL/TLS      | `resend`, with your API key as the password                                             |

## If it does not work

The test message explains the usual causes. Also check:

- **Cloud hosts block port 25** (and sometimes 465 or 587) on new accounts. Use your provider's alternative port, or ask the host to lift the block.
- **Mail lands in spam or is rejected.** Send from an address on a domain you control and add the SPF and DKIM records your provider asks for. A transactional provider (rows above) is far more reliable than a home or office server.
- **Sent but nothing arrives.** Settings, then Email, lists the most recent messages and their status.

## What it is used for

- **Invitations.** When you invite someone, the invitation is also emailed to them. The link is still shown to you, so you can share it yourself if email is off or slow.
- **Forgotten passwords.** With email on, the sign-in page offers "Forgot password?". The emailed link works once, expires in an hour and signs the person out everywhere when used. Asking always gets the same answer, so it never shows whether an address has an account, and one address can be mailed at most three times an hour. Without email, the owner command on the server still resets a password (see the install guide).

- **Reminders and notifications.** A task coming due, a mention and a morning summary can also arrive by email, when the person chose it (Notifications, then Settings). Quiet hours hold them until the morning. Without email these stay in the app.

## Limits and good to know

- A workspace queues at most 100 emails an hour; the rest are recorded as not sent.
- Emails go through the background job queue, so a slow or failing mail server never slows the app. A failed email is retried a few times and then marked failed.
- The browser-only edition has no server and cannot send email.
- The mail server address is typed by an owner or admin, and the server connects to it. On a network where that matters, restrict who is an owner or admin, or use `SMTP_URL` and let people only test it.
