import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import { setRecordTags, type Tag } from "../fields";
import {
  companySchema,
  contactSchema,
  recordExtras,
  type Company,
  type Contact,
} from "./model";

const timestamp = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .nullable();
export const companyRecordSchema = companySchema.omit({ tagIds: true }).extend({
  ...recordExtras,
  archivedAt: timestamp,
  version: z.number().int().positive(),
  contactCount: z.number().int().nonnegative(),
});
export const contactRecordSchema = contactSchema.omit({ tagIds: true }).extend({
  ...recordExtras,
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
// Tags are their own resource: save them after the record when they changed.
async function syncTags(
  workspaceId: string,
  type: "company" | "contact",
  id: string,
  wanted: readonly string[],
  current: readonly Tag[],
) {
  const same =
    wanted.length === current.length &&
    wanted.every((tagId) => current.some((tag) => tag.id === tagId));
  if (same) return undefined;
  try {
    await setRecordTags(workspaceId, type, id, [...wanted]);
    return undefined;
  } catch (error) {
    // The record itself is saved; report the tags instead of failing the whole save.
    return error instanceof Error ? error.message : "Could not save the tags.";
  }
}

export async function saveCompany(
  workspaceId: string,
  company: Company,
  version?: number,
) {
  const { tagIds, ...fields } = companySchema.omit({ id: true }).parse(company);
  const saved = await apiRequest(
    `/api/workspaces/${workspaceId}/companies${version ? `/${company.id}` : ""}`,
    companyRecordSchema,
    {
      method: version ? "PATCH" : "POST",
      body: {
        ...fields,
        ...(version ? { expectedVersion: version } : { requestId: company.id }),
      },
      trustServerMessage: "validation",
    },
  );
  const tagError = await syncTags(
    workspaceId,
    "company",
    saved.id,
    tagIds,
    saved.tags,
  );
  return { ...saved, tagError };
}
export async function saveContact(
  workspaceId: string,
  contact: Contact,
  version?: number,
) {
  const { tagIds, ...fields } = contactSchema.omit({ id: true }).parse(contact);
  const saved = await apiRequest(
    `/api/workspaces/${workspaceId}/contacts${version ? `/${contact.id}` : ""}`,
    contactRecordSchema,
    {
      method: version ? "PATCH" : "POST",
      body: {
        ...fields,
        ...(version ? { expectedVersion: version } : { requestId: contact.id }),
      },
      trustServerMessage: "validation",
    },
  );
  const tagError = await syncTags(
    workspaceId,
    "contact",
    saved.id,
    tagIds,
    saved.tags,
  );
  return { ...saved, tagError };
}
