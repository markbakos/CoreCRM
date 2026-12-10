import { z } from "zod";
import { tagSchema } from "../fields";

const methodSchema = z.object({
  kind: z.enum(["email", "phone"]),
  label: z.enum(["work", "home", "mobile", "other"]),
  value: z.string().trim().min(1).max(254),
});
export type ContactMethod = z.infer<typeof methodSchema>;
export const maxMethods = 10;

const recordFields = {
  id: z.uuid(),
  name: z.string().trim().min(1, "Enter a name.").max(100),
  archivedAt: z.iso.datetime().nullable(),
};
export const companySchema = z.object({
  ...recordFields,
  domain: z
    .string()
    .trim()
    .max(253)
    .refine(
      (value) =>
        !value ||
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value),
      "Enter a domain such as example.com, without https:// or a path.",
    ),
  industry: z.string().trim().max(100),
  notes: z.string().max(5000),
  custom: z.record(z.string(), z.unknown()),
  tagIds: z.array(z.uuid()),
});
export const contactSchema = z.object({
  ...recordFields,
  email: z.union([z.literal(""), z.string().trim().email()]),
  phone: z.string().trim().max(50),
  jobTitle: z.string().trim().max(100),
  companyId: z.uuid().nullable(),
  notes: z.string().max(5000),
  methods: z.array(methodSchema).max(maxMethods),
  custom: z.record(z.string(), z.unknown()),
  tagIds: z.array(z.uuid()),
});
export type Company = z.infer<typeof companySchema>;
export type Contact = z.infer<typeof contactSchema>;

/** What the server sends for a company or contact on top of what is edited. */
export const recordExtras = { tags: z.array(tagSchema) };
