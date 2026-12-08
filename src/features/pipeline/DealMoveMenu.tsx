import type { MutationResult } from "../../shared/lib/mutationResult";
import { useId, useRef, useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { Button, IconButton } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Popover } from "../../shared/ui/Popover";
import { stages, type Deal, type DealMove } from "./model";

type MovePosition =
  { kind: "current" } | { kind: "end" } | { kind: "before"; id: string };

export type DealMoveMenuProps = {
  deal: Deal;
  deals: readonly Deal[];
  onMove: (move: DealMove) => MutationResult;
};
export function DealMoveMenu({ deal, deals, onMove }: DealMoveMenuProps) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState("");
  const [stage, setStage] = useState(deal.stage);
  const [position, setPosition] = useState<MovePosition>({ kind: "current" });
  const peers = deals.filter(
    (item) => item.stage === stage && item.id !== deal.id,
  );
  return (
    <>
      <IconButton
        aria-label={`Move ${deal.title}`}
        id={`move-${deal.id}`}
        title="Move deal"
        aria-expanded={isOpen}
        popoverTarget={id}
        onClick={() => {
          setError("");
          setStage(deal.stage);
          setPosition({ kind: "current" });
        }}
      >
        <ArrowRightLeft size={14} aria-hidden="true" />
      </IconButton>
      <Popover
        id={id}
        ref={popover}
        aria-label={`Move ${deal.title}`}
        onToggle={(event) => setIsOpen(event.newState === "open")}
      >
        {isOpen && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const result =
                position.kind === "current" && stage === deal.stage
                  ? ({ ok: true } as const)
                  : onMove({
                      id: deal.id,
                      stage,
                      beforeId: position.kind === "before" ? position.id : null,
                    });
              if (result.ok) {
                popover.current?.hidePopover();
                requestAnimationFrame(() =>
                  document.getElementById(`move-${deal.id}`)?.focus(),
                );
              } else {
                setError(result.error);
              }
            }}
          >
            <h2>Move deal</h2>
            <FormField label="Destination stage">
              <select
                aria-label="Destination stage"
                autoFocus
                value={stage}
                onChange={(event) => {
                  const next = stages.find(
                    (item) => item === event.target.value,
                  );
                  if (next) {
                    setStage(next);
                    setPosition(
                      next === deal.stage
                        ? { kind: "current" }
                        : { kind: "end" },
                    );
                  }
                }}
              >
                {stages.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Position">
              <select
                aria-label="Position"
                value={position.kind === "before" ? position.id : position.kind}
                onChange={(event) => {
                  const id = event.target.value;
                  if (id === "current") setPosition({ kind: "current" });
                  else if (id === "end") setPosition({ kind: "end" });
                  else if (peers.some((item) => item.id === id))
                    setPosition({ kind: "before", id });
                }}
              >
                {stage === deal.stage && (
                  <option value="current">Current position</option>
                )}
                {peers.map((item) => (
                  <option key={item.id} value={item.id}>
                    Before {item.title}
                  </option>
                ))}
                <option value="end">End of stage</option>
              </select>
            </FormField>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="popover-actions">
              <Button popoverTarget={id} popoverTargetAction="hide">
                Cancel
              </Button>
              <Button variant="primary" type="submit">
                Move deal
              </Button>
            </div>
          </form>
        )}
      </Popover>
    </>
  );
}
