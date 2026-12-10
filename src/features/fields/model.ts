import { z } from "zod";

export const entities = ["company", "contact", "deal"] as const;
export type Entity = (typeof entities)[number];
export const entityLabels: Record<Entity, string> = {
  company: "Companies",
  contact: "Contacts",
  deal: "Deals",
};

export const fieldTypes = [
  "text",
  "longtext",
  "number",
  "money",
  "date",
  "checkbox",
  "choice",
  "multichoice",
  "url",
  "email",
  "phone",
  "user",
] as const;
export type FieldType = (typeof fieldTypes)[number];
export const fieldTypeLabels: Record<FieldType, string> = {
  text: "Text",
  longtext: "Long text",
  number: "Number",
  money: "Money",
  date: "Date",
  checkbox: "Yes / no",
  choice: "Choice",
  multichoice: "Multiple choice",
  url: "Link",
  email: "Email",
  phone: "Phone",
  user: "Person",
};

export const choiceColors = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
] as const;
const choiceSchema = z.object({
  id: z.string(),
  label: z.string(),
  color: z.enum(choiceColors).optional(),
  archived: z.boolean().optional(),
});
export type Choice = z.infer<typeof choiceSchema>;

export const fieldSchema = z.object({
  id: z.uuid(),
  entity: z.enum(entities),
  key: z.string(),
  label: z.string(),
  type: z.enum(fieldTypes),
  options: z.object({
    choices: z.array(choiceSchema).optional(),
    currency: z.string().optional(),
    decimals: z.number().optional(),
  }),
  required: z.boolean(),
  defaultValue: z.unknown(),
  help: z.string().nullable(),
  position: z.number().int(),
  pinned: z.boolean(),
  archivedAt: z.string().nullable(),
  version: z.number().int().positive(),
});
export type CustomField = z.infer<typeof fieldSchema>;

export const tagSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color: z.enum(choiceColors),
});
export type Tag = z.infer<typeof tagSchema>;
export const tagWithUsesSchema = tagSchema.extend({
  uses: z.number().int().nonnegative(),
});

/** The values a record stores for its custom fields, by field key. */
export type CustomValues = Record<string, unknown>;
export const customValuesSchema = z.record(z.string(), z.unknown());
