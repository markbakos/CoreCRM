import { z } from "zod";
import { customValuesSchema, tagSchema } from "../fields";
import { formatMoney, minorDigits } from "../../shared/lib/money";

export { formatMoney };

const timestamp = z.iso.datetime({ offset: true }).nullable();
export const stageSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(["open", "won", "lost"]),
  position: z.number().int(),
});
export const pipelineSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  archivedAt: timestamp,
  /** Days without activity after which an open deal with no upcoming task is flagged; null turns it off. */
  stalledAfterDays: z.number().int().positive().nullable(),
  version: z.number().int().positive(),
  stages: z.array(stageSchema),
});
const nextTaskSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  dueOn: z.string().nullable(),
  dueTime: z.string().nullable(),
  bucket: z.enum(["overdue", "today", "upcoming", "later", "none"]),
});
export const dealSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  companyId: z.uuid().nullable(),
  companyName: z.string().nullable(),
  contactId: z.uuid().nullable(),
  contactName: z.string().nullable(),
  ownerId: z.string().nullable(),
  ownerName: z.string().nullable(),
  pipelineId: z.uuid(),
  stageId: z.uuid(),
  position: z.number().int(),
  amountMinor: z.number().int().nonnegative().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  expectedCloseOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  closeReason: z.string().nullable(),
  // The earliest unfinished task of the deal; null when nobody has planned a next step.
  nextTask: nextTaskSchema.nullable(),
  notes: z.string(),
  custom: customValuesSchema,
  tags: z.array(tagSchema),
  archivedAt: timestamp,
  version: z.number().int().positive(),
});
export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(["owner", "admin", "member"]),
});
export const settingsSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  defaultCurrency: z.string().regex(/^[A-Z]{3}$/),
  timeZone: z.string(),
  closeReasons: z.array(z.string()),
  role: z.enum(["owner", "admin", "member"]),
});
export type Stage = z.infer<typeof stageSchema>;
export type Pipeline = z.infer<typeof pipelineSchema>;
export type Deal = z.infer<typeof dealSchema>;
export type Member = z.infer<typeof memberSchema>;
export type WorkspaceSettings = z.infer<typeof settingsSchema>;
export type DealMove = {
  id: string;
  stageId: string;
  beforeId: string | null;
};

export function amountToText(amountMinor: number | null, currency: string) {
  if (amountMinor === null) return "";
  const digits = minorDigits(currency);
  return (amountMinor / 10 ** digits).toFixed(digits);
}

type ParsedAmount =
  { ok: true; amountMinor: number | null } | { ok: false; error: string };

export function parseAmount(text: string, currency: string): ParsedAmount {
  const value = text.trim().replaceAll(",", "");
  if (!value) return { ok: true, amountMinor: null };
  const digits = minorDigits(currency);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match)
    return { ok: false, error: "Enter the deal value as a positive number." };
  const [, whole = "0", fraction = ""] = match;
  if (fraction.length > digits)
    return {
      ok: false,
      error:
        digits === 0
          ? `${currency} has no decimal places.`
          : `${currency} allows ${digits} decimal places.`,
    };
  const minor = Number(whole + fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(minor))
    return { ok: false, error: "That deal value is too large." };
  return { ok: true, amountMinor: minor };
}

type CurrencyTotal = { currency: string; amountMinor: number };

// Totals are kept per currency; amounts in different currencies are never added.
export function totalsByCurrency(deals: readonly Deal[]): CurrencyTotal[] {
  const totals = new Map<string, number>();
  for (const deal of deals)
    if (deal.amountMinor !== null)
      totals.set(
        deal.currency,
        (totals.get(deal.currency) ?? 0) + deal.amountMinor,
      );
  return [...totals]
    .map(([currency, amountMinor]) => ({ currency, amountMinor }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function formatTotals(totals: readonly CurrencyTotal[]) {
  return totals.length
    ? totals
        .map((total) => formatMoney(total.amountMinor, total.currency))
        .join(" + ")
    : "No value";
}

export function dealsInStage(deals: readonly Deal[], stageId: string) {
  return deals.filter((deal) => deal.stageId === stageId);
}

// Mirrors the server's ordering so a move can be shown before it is confirmed.
export function moveDealInList(
  deals: readonly Deal[],
  move: DealMove,
): Deal[] | null {
  const source = deals.find((deal) => deal.id === move.id);
  if (!source || move.beforeId === move.id) return null;
  const peers = deals
    .filter((deal) => deal.stageId === move.stageId && deal.id !== move.id)
    .sort((a, b) => a.position - b.position);
  let index = peers.length;
  if (move.beforeId !== null) {
    index = peers.findIndex((deal) => deal.id === move.beforeId);
    if (index < 0) return null;
  }
  const order = [...peers];
  order.splice(index, 0, { ...source, stageId: move.stageId });
  const positions = new Map(order.map((deal, position) => [deal.id, position]));
  return deals.map((deal) =>
    positions.has(deal.id)
      ? {
          ...deal,
          stageId: deal.id === move.id ? move.stageId : deal.stageId,
          position: positions.get(deal.id) ?? deal.position,
        }
      : deal,
  );
}
