import { z } from "zod";

const known = new Set(Intl.supportedValuesOf("currency"));
export const currencyCode = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .refine((code) => known.has(code), "Unsupported currency code.");
