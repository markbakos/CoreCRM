import { z } from "zod";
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
});
export const contactSchema = z.object({
  ...recordFields,
  email: z.union([z.literal(""), z.string().trim().email()]),
  phone: z.string().trim().max(50),
  jobTitle: z.string().trim().max(100),
  companyId: z.uuid().nullable(),
  notes: z.string().max(5000),
});
export type Company = z.infer<typeof companySchema>;
export type Contact = z.infer<typeof contactSchema>;
