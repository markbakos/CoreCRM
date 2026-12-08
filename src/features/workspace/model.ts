import { z } from "zod";
import { dealSchema, type Deal } from "../pipeline";
import {
  companySchema,
  contactSchema,
  type Company,
  type Contact,
} from "../relationships";
export const workspaceSchema = z
  .object({
    version: z.literal(2),
    deals: z.array(dealSchema).max(500),
    companies: z.array(companySchema).max(500),
    contacts: z.array(contactSchema).max(500),
  })
  .superRefine((workspace, ctx) => {
    const companies = new Map(
      workspace.companies.map((item) => [item.id, item]),
    );
    const contacts = new Map(workspace.contacts.map((item) => [item.id, item]));
    for (const collection of [
      workspace.deals,
      workspace.companies,
      workspace.contacts,
    ]) {
      if (new Set(collection.map((item) => item.id)).size !== collection.length)
        ctx.addIssue({ code: "custom", message: "Duplicate record ID." });
    }
    for (const contact of workspace.contacts) {
      if (contact.companyId && !companies.has(contact.companyId))
        ctx.addIssue({
          code: "custom",
          message: "The contact company no longer exists.",
        });
    }
    for (const deal of workspace.deals) {
      if (deal.companyId && !companies.has(deal.companyId))
        ctx.addIssue({
          code: "custom",
          message: "The deal company no longer exists.",
        });
      const contact = deal.contactId ? contacts.get(deal.contactId) : null;
      if (deal.contactId && !contact)
        ctx.addIssue({
          code: "custom",
          message: "The deal contact no longer exists.",
        });
      if (
        contact?.companyId &&
        deal.companyId &&
        contact.companyId !== deal.companyId
      )
        ctx.addIssue({
          code: "custom",
          message:
            "The contact belongs to a different company. Update the linked deal or contact first.",
        });
    }
  });
export type Workspace = z.infer<typeof workspaceSchema>;
const legacySchema = z.object({
  version: z.literal(1),
  deals: z.array(dealSchema).max(500),
});
export function parseWorkspace(value: unknown): Workspace {
  const legacy = legacySchema.safeParse(value);
  return workspaceSchema.parse(
    legacy.success
      ? { version: 2, deals: legacy.data.deals, companies: [], contacts: [] }
      : value,
  );
}
export function resolveDeals(workspace: Workspace): Deal[] {
  const companies = new Map(
    workspace.companies.map((item) => [item.id, item.name]),
  );
  const contacts = new Map(
    workspace.contacts.map((item) => [item.id, item.name]),
  );
  return workspace.deals.map((deal) => ({
    ...deal,
    company: deal.companyId
      ? (companies.get(deal.companyId) ?? deal.company)
      : deal.company,
    contact: deal.contactId
      ? (contacts.get(deal.contactId) ?? deal.contact)
      : deal.contact,
  }));
}
export function upsertRecord<T extends { id: string }>(
  records: readonly T[],
  record: T,
): T[] {
  return records.some((item) => item.id === record.id)
    ? records.map((item) => (item.id === record.id ? record : item))
    : [...records, record];
}
export type { Deal, Company, Contact };
