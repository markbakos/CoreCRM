import { ArrowUpRight, Circle, Clock3 } from "lucide-react";
import { formatMoney, type Deal } from "./model";
export function DealCard({
  deal,
  onOpen,
}: {
  deal: Deal;
  onOpen: (deal: Deal) => void;
}) {
  return (
    <button className="deal-card" onClick={() => onOpen(deal)}>
      <span className="company-line">
        <span className={"company-avatar tone-" + (deal.company.length % 4)}>
          {deal.company.slice(0, 1)}
        </span>
        {deal.company}
        <ArrowUpRight size={14} className="card-arrow" />
      </span>
      <strong>{deal.title}</strong>
      <span className="deal-value">{formatMoney(deal.amount)}</span>
      <span className={"next-action " + (!deal.nextAction ? "missing" : "")}>
        {deal.nextAction ? <Clock3 size={13} /> : <Circle size={13} />}
        <span>{deal.nextAction || "Add a next action"}</span>
      </span>
      <span className="card-bottom">
        <span>{deal.contact || "No contact yet"}</span>
        <span className="person-avatar" title={deal.owner}>
          {deal.owner
            .split(" ")
            .map((word) => word[0])
            .join("")}
        </span>
      </span>
    </button>
  );
}
