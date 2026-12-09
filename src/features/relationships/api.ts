import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import {
  companySchema,
  contactSchema,
  type Company,
  type Contact,
} from "./model";

const timestamp = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .nullable();
export const companyRecordSchema = companySchema.extend({
  archivedAt: timestamp,
  version: z.number().int().positive(),
  contactCount: z.number().int().nonnegative(),
});
export const contactRecordSchema = contactSchema.extend({
  archivedAt: timestamp,
  version: z.number().int().positive(),
  companyName: z.string().nullable(),
});
export type CompanyRecord = z.infer<typeof companyRecordSchema>;
export type ContactRecord = z.infer<typeof contactRecordSchema>;
export type RelationshipFilters = {
  q: string;
  sort: "asc" | "desc";
  archived: "exclude" | "include";
};
export type CursorPage<T> = {
  items: T[];
  total: number;
  nextCursor: string | null;
};
function pageSchema<T>(schema: z.ZodType<T>) {
  return z.object({
    items: z.array(schema).max(100),
    total: z.number().int().nonnegative(),
    nextCursor: z.string().nullable(),
  });
}
function listPath(
  workspaceId: string,
  resource: "companies" | "contacts",
  filters: RelationshipFilters,
  after: string | null,
) {
  const query = new URLSearchParams({
    ...filters,
    limit: "25",
    ...(after ? { after } : {}),
  });
  return `/api/workspaces/${workspaceId}/${resource}?${query}`;
}
export function getCompanies(
  workspaceId: string,
  filters: RelationshipFilters,
  after: string | null,
  signal?: AbortSignal,
) {
  return apiRequest(
    listPath(workspaceId, "companies", filters, after),
    pageSchema(companyRecordSchema),
    { signal },
  );
}
export function getContacts(
  workspaceId: string,
  filters: RelationshipFilters,
  after: string | null,
  signal?: AbortSignal,
) {
  return apiRequest(
    listPath(workspaceId, "contacts", filters, after),
    pageSchema(contactRecordSchema),
    { signal },
  );
}
export function getCompany(
  workspaceId: string,
  id: string,
  signal?: AbortSignal,
) {
  return apiRequest(
    `/api/workspaces/${workspaceId}/companies/${id}`,
    companyRecordSchema,
    { signal },
  );
}
export function getContact(
  workspaceId: string,
  id: string,
  signal?: AbortSignal,
) {
  return apiRequest(
    `/api/workspaces/${workspaceId}/contacts/${id}`,
    contactRecordSchema,
    { signal },
  );
}
export function saveCompany(
  workspaceId: string,
  company: Company,
  version?: number,
) {
  const fields = companySchema.omit({ id: true }).parse(company);
  return apiRequest(
    `/api/workspaces/${workspaceId}/companies${version ? `/${company.id}` : ""}`,
    companyRecordSchema,
    {
      method: version ? "PATCH" : "POST",
      body: {
        ...fields,
        ...(version ? { expectedVersion: version } : { requestId: company.id }),
      },
    },
  );
}
export function saveContact(
  workspaceId: string,
  contact: Contact,
  version?: number,
) {
  const fields = contactSchema.omit({ id: true }).parse(contact);
  return apiRequest(
    `/api/workspaces/${workspaceId}/contacts${version ? `/${contact.id}` : ""}`,
    contactRecordSchema,
    {
      method: version ? "PATCH" : "POST",
      body: {
        ...fields,
        ...(version ? { expectedVersion: version } : { requestId: contact.id }),
      },
    },
  );
}
