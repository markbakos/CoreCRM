import type { MailSecurity } from "./api";

export type MailProvider = {
  id: string;
  label: string;
  host: string;
  port: number;
  security: MailSecurity;
  /** What to enter as the username and password. */
  help: string;
};

/** Common services, so most people only enter their login. Values are the providers' published SMTP settings. */
export const mailProviders: readonly MailProvider[] = [
  {
    id: "gmail",
    label: "Gmail or Google Workspace",
    host: "smtp.gmail.com",
    port: 587,
    security: "starttls",
    help: "Use your address and an app password (Google Account, Security, App passwords), not your normal password.",
  },
  {
    id: "microsoft",
    label: "Microsoft 365 or Outlook",
    host: "smtp.office365.com",
    port: 587,
    security: "starttls",
    help: "Use your address and password. SMTP sending must be allowed for the mailbox.",
  },
  {
    id: "ses",
    label: "Amazon SES",
    host: "email-smtp.us-east-1.amazonaws.com",
    port: 587,
    security: "starttls",
    help: "Use the SMTP credentials from the SES console, and change the region in the server name if yours differs.",
  },
  {
    id: "postmark",
    label: "Postmark",
    host: "smtp.postmarkapp.com",
    port: 587,
    security: "starttls",
    help: "Use your server token as both the username and the password.",
  },
  {
    id: "mailgun",
    label: "Mailgun",
    host: "smtp.mailgun.org",
    port: 587,
    security: "starttls",
    help: "Use postmaster@your-domain and the SMTP password from Mailgun.",
  },
  {
    id: "brevo",
    label: "Brevo",
    host: "smtp-relay.brevo.com",
    port: 587,
    security: "starttls",
    help: "Use your Brevo login and an SMTP key.",
  },
  {
    id: "resend",
    label: "Resend",
    host: "smtp.resend.com",
    port: 465,
    security: "tls",
    help: "Use resend as the username and your API key as the password.",
  },
];
