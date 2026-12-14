import type { AuditEvent } from "./api";

export const auditFamilies = [
  { id: "", label: "Everything" },
  { id: "key", label: "API keys" },
  { id: "webhook", label: "Webhooks" },
  { id: "member", label: "People and roles" },
  { id: "invitation", label: "Invitations" },
  { id: "workspace", label: "Workspace settings and data" },
  { id: "mail", label: "Email settings" },
  { id: "audit", label: "Audit log exports" },
] as const;

const labels: Record<string, string> = {
  "key.created": "Made an API key",
  "key.revoked": "Revoked an API key",
  "key.used": "API key used",
  "webhook.created": "Added a webhook",
  "webhook.updated": "Changed a webhook",
  "webhook.deleted": "Deleted a webhook",
  "webhook.replayed": "Resent a webhook delivery",
  "member.invited": "Invited someone",
  "member.role_changed": "Changed a role",
  "member.removed": "Removed a person",
  "invitation.revoked": "Cancelled an invitation",
  "workspace.settings_changed": "Changed workspace settings",
  "workspace.exported": "Exported the workspace",
  "workspace.imported": "Imported a workspace file",
  "mail.settings_changed": "Changed email settings",
  "mail.settings_removed": "Removed email settings",
  "audit.exported": "Exported the audit log",
};

export const eventLabel = (event: AuditEvent) =>
  labels[event.kind] ?? event.kind;

/** The facts worth showing beside an event, in plain words. */
export function eventSummary(event: AuditEvent) {
  const parts: string[] = [];
  if (event.subject) parts.push(event.subject);
  const detail = event.detail;
  if (typeof detail.role === "string") parts.push(`role ${detail.role}`);
  if (Array.isArray(detail.scopes))
    parts.push(`${detail.scopes.length} permissions`);
  if (typeof detail.url === "string") parts.push(detail.url);
  if (typeof detail.timeZone === "string") parts.push(detail.timeZone);
  return parts.join(" · ");
}
