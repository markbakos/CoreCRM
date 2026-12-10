import { Circle, Clock3 } from "lucide-react";
import type { ReactNode } from "react";
import * as ActionCard from "../../shared/ui/ActionCard";
import { Avatar } from "../../shared/ui/Avatar";
import { Chip } from "../../shared/ui/Chip";
import { formatMoney, type Deal } from "./model";

export function DealCard({
  deal,
  details = [],
  onOpen,
  children,
}: {
  deal: Deal;
  /** Short lines from the pinned custom fields. */
  details?: readonly string[];
  onOpen: (deal: Deal) => void;
  children?: ReactNode;
}) {
  return (
    <ActionCard.Frame>
      <ActionCard.Root onClick={() => onOpen(deal)}>
        <ActionCard.Header>
          <Avatar
            name={deal.companyName ?? "No company"}
            variant="organization"
            aria-hidden="true"
          />
          {deal.companyName ?? "No company"}
        </ActionCard.Header>
        <ActionCard.Title>{deal.title}</ActionCard.Title>
        <ActionCard.Value>
          {formatMoney(deal.amountMinor, deal.currency)}
        </ActionCard.Value>
        {details.map((line) => (
          <ActionCard.Metadata key={line}>
            <span>{line}</span>
          </ActionCard.Metadata>
        ))}
        <ActionCard.Metadata className={!deal.nextTask ? "missing" : ""}>
          {deal.nextTask ? (
            <Clock3 size={13} aria-hidden="true" />
          ) : (
            <Circle size={13} aria-hidden="true" />
          )}
          <span>{deal.nextTask?.title ?? "Add a task"}</span>
          {deal.nextTask &&
            (deal.nextTask.bucket === "overdue" ||
              deal.nextTask.bucket === "today") && (
              <Chip
                variant={
                  deal.nextTask.bucket === "overdue" ? "danger" : "warning"
                }
              >
                {deal.nextTask.bucket === "overdue" ? "Overdue" : "Today"}
              </Chip>
            )}
        </ActionCard.Metadata>
        <ActionCard.Footer>
          <span>{deal.contactName ?? "No contact yet"}</span>
          {deal.ownerName ? <Avatar name={deal.ownerName} /> : null}
        </ActionCard.Footer>
      </ActionCard.Root>
      {children && <ActionCard.Actions>{children}</ActionCard.Actions>}
    </ActionCard.Frame>
  );
}
