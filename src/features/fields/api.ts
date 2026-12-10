import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import {
  fieldSchema,
  tagSchema,
  tagWithUsesSchema,
  type Choice,
  type CustomField,
  type Entity,
} from "./model";

const items = <T>(schema: z.ZodType<T>) =>
  z.object({ items: z.array(schema) }).transform((value) => value.items);
const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;

// New choices have no id yet; the server gives each one a stable id.
export type FieldInput = {
  label: string;
  type: CustomField["type"];
  options: Omit<CustomField["options"], "choices"> & {
    choices?: (Omit<Choice, "id"> & { id?: string })[];
  };
  required: boolean;
  help: string | null;
  pinned: boolean;
};

export function getFields(
  workspaceId: string,
  options: { entity?: Entity; includeArchived?: boolean } = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({
    ...(options.entity ? { entity: options.entity } : {}),
    archived: options.includeArchived ? "include" : "exclude",
  });
  return apiRequest(
    `${base(workspaceId)}/custom-fields?${query}`,
    items(fieldSchema),
    { signal },
  );
}

export function createField(
  workspaceId: string,
  entity: Entity,
  input: FieldInput,
) {
  return apiRequest(`${base(workspaceId)}/custom-fields`, fieldSchema, {
    method: "POST",
    body: { entity, ...input },
    trustServerMessage: true,
  });
}

export function updateField(
  workspaceId: string,
  field: CustomField,
  input: Partial<FieldInput> & { archivedAt?: string | null },
) {
  return apiRequest(
    `${base(workspaceId)}/custom-fields/${field.id}`,
    fieldSchema,
    {
      method: "PATCH",
      body: { ...input, expectedVersion: field.version },
      trustServerMessage: true,
    },
  );
}

export function reorderFields(
  workspaceId: string,
  entity: Entity,
  ids: string[],
) {
  return apiRequest(`${base(workspaceId)}/custom-fields/order`, z.undefined(), {
    method: "POST",
    body: { entity, ids },
    trustServerMessage: true,
  });
}

export function getTags(workspaceId: string, signal?: AbortSignal) {
  return apiRequest(`${base(workspaceId)}/tags`, items(tagWithUsesSchema), {
    signal,
  });
}

export function createTag(workspaceId: string, name: string) {
  return apiRequest(`${base(workspaceId)}/tags`, tagSchema, {
    method: "POST",
    body: { name },
    trustServerMessage: true,
  });
}

export function setRecordTags(
  workspaceId: string,
  type: Entity,
  id: string,
  tagIds: string[],
) {
  return apiRequest(
    `${base(workspaceId)}/records/${type}/${id}/tags`,
    z.unknown(),
    { method: "PUT", body: { tagIds }, trustServerMessage: true },
  );
}

const memberSchema = z.object({ userId: z.string(), name: z.string() });
export type MemberRef = z.infer<typeof memberSchema>;

/** The people a person-type field or filter can point at. */
export function getMemberRefs(workspaceId: string, signal?: AbortSignal) {
  return apiRequest(`${base(workspaceId)}/members`, items(memberSchema), {
    signal,
  });
}

/** The currency money fields use when a field names none. */
export function getDefaultCurrency(workspaceId: string, signal?: AbortSignal) {
  return apiRequest(
    `${base(workspaceId)}/settings`,
    z
      .object({ defaultCurrency: z.string() })
      .transform((v) => v.defaultCurrency),
    { signal },
  );
}
