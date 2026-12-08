import { Circle, Clock3 } from "lucide-react";
import type { ReactNode } from "react";
import * as ActionCard from "../../shared/ui/ActionCard";
import { Avatar } from "../../shared/ui/Avatar";
import { formatMoney, type Deal } from "./model";
export function DealCard({
  deal,
  onOpen,
  children,
}: {
  deal: Deal;
  onOpen: (deal: Deal) => void;
  children?: ReactNode;
}) {
  return (
    <ActionCard.Frame>
      <ActionCard.Root onClick={() => onOpen(deal)}>
        <ActionCard.Header>
          <Avatar
            name={deal.company}
            variant="organization"
            aria-hidden="true"
          />
          {deal.company}
        </ActionCard.Header>
        <ActionCard.Title>{deal.title}</ActionCard.Title>
        <ActionCard.Value>{formatMoney(deal.amount)}</ActionCard.Value>
        <ActionCard.Metadata className={!deal.nextAction ? "missing" : ""}>
          {deal.nextAction ? (
            <Clock3 size={13} aria-hidden="true" />
          ) : (
            <Circle size={13} aria-hidden="true" />
          )}
          <span>{deal.nextAction || "Add a next action"}</span>
        </ActionCard.Metadata>
        <ActionCard.Footer>
          <span>{deal.contact || "No contact yet"}</span>
          <Avatar name={deal.owner} />
        </ActionCard.Footer>
      </ActionCard.Root>
      {children && <ActionCard.Actions>{children}</ActionCard.Actions>}
    </ActionCard.Frame>
  );
}
