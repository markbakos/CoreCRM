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
  companyId: z.uuid().nullable().default(null),
  contactId: z.uuid().nullable().default(null),
  company: z.string().trim().min(1).max(100),
  contact: z.string().trim().max(100),
  amount: z.number().int().min(0).max(100_000_000),
  stage: z.enum(stages),
  owner: z.enum(["Alex Morgan", "Jamie Chen"]),
  nextAction: z.string().trim().max(160),
  notes: z.string().max(5000),
});
export type Deal = z.infer<typeof dealSchema>;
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

export type DealMove = {
  id: string;
  stage: Deal["stage"];
  beforeId: string | null;
};

export function moveDealInList(
  records: readonly Deal[],
  move: DealMove,
): Deal[] | null {
  const source = records.find((record) => record.id === move.id);
  if (!source || !stages.includes(move.stage) || move.beforeId === move.id)
    return null;
  const remaining = records.filter((record) => record.id !== move.id);
  let destination = remaining.length;
  if (move.beforeId !== null) {
    destination = remaining.findIndex(
      (record) => record.id === move.beforeId && record.stage === move.stage,
    );
    if (destination < 0) return null;
  } else {
    for (let index = remaining.length - 1; index >= 0; index--) {
      if (remaining[index]?.stage === move.stage) {
        destination = index + 1;
        break;
      }
    }
  }
  return [
    ...remaining.slice(0, destination),
    { ...source, stage: move.stage },
    ...remaining.slice(destination),
  ];
}
