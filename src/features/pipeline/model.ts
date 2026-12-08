import { z } from "zod";
export const stages = [
  "New",
  "Qualified",
  "Proposal",
  "Negotiation",
  "Won",
  "Lost",
] as const;
export const dealSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(120),
  company: z.string().trim().min(1).max(100),
  contact: z.string().trim().max(100),
  amount: z.number().int().min(0).max(100_000_000),
  stage: z.enum(stages),
  owner: z.enum(["Alex Morgan", "Jamie Chen"]),
  nextAction: z.string().trim().max(160),
  notes: z.string().max(5000),
});
export type Deal = z.infer<typeof dealSchema>;
export const workspaceSchema = z.object({
  version: z.literal(1),
  deals: z.array(dealSchema).max(500),
});
export function filterDeals(
  deals: readonly Deal[],
  query: string,
  owner: string,
) {
  const normalized = query.trim().toLocaleLowerCase();
  return deals.filter(
    (deal) =>
      (owner === "all" || deal.owner === owner) &&
      [deal.title, deal.company, deal.contact].some((value) =>
        value.toLocaleLowerCase().includes(normalized),
      ),
  );
}
export function formatMoney(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}
export function summarizeDeals(deals: readonly Deal[]) {
  const open = deals.filter(
    (deal) => deal.stage !== "Won" && deal.stage !== "Lost",
  );
  return {
    openCount: open.length,
    openValue: open.reduce((total, deal) => total + deal.amount, 0),
    missingAction: open.filter((deal) => !deal.nextAction).length,
    wonValue: deals
      .filter((deal) => deal.stage === "Won")
      .reduce((total, deal) => total + deal.amount, 0),
  };
}
