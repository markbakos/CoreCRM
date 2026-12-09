import { useId, useRef, useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { Button, IconButton } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Popover } from "../../shared/ui/Popover";
import type { Deal, DealMove, Stage } from "./model";
import { Notice } from "../../shared/ui/Notice";
import { Actions } from "../../shared/ui/Stack";

type MovePosition =
  { kind: "current" } | { kind: "end" } | { kind: "before"; id: string };

export type DealMoveMenuProps = {
  deal: Deal;
  deals: readonly Deal[];
  stages: readonly Stage[];
  onMove: (move: DealMove, stageName: string) => boolean;
};

export function DealMoveMenu({
  deal,
  deals,
  stages,
  onMove,
}: DealMoveMenuProps) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState("");
  const [stageId, setStageId] = useState(deal.stageId);
  const [position, setPosition] = useState<MovePosition>({ kind: "current" });
  const peers = deals
    .filter((item) => item.stageId === stageId && item.id !== deal.id)
    .sort((a, b) => a.position - b.position);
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
          setStageId(deal.stageId);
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
              const stage = stages.find((item) => item.id === stageId);
              if (!stage) return;
              const unchanged =
                position.kind === "current" && stageId === deal.stageId;
              const accepted =
                unchanged ||
                onMove(
                  {
                    id: deal.id,
                    stageId,
                    beforeId: position.kind === "before" ? position.id : null,
                  },
                  stage.name,
                );
              if (accepted) {
                popover.current?.hidePopover();
                requestAnimationFrame(() =>
                  document.getElementById(`move-${deal.id}`)?.focus(),
                );
              } else {
                setError("That position is no longer available.");
              }
            }}
          >
            <h2>Move deal</h2>
            <FormField label="Destination stage">
              <select
                aria-label="Destination stage"
                autoFocus
                value={stageId}
                onChange={(event) => {
                  const next = stages.find(
                    (item) => item.id === event.target.value,
                  );
                  if (next) {
                    setStageId(next.id);
                    setPosition(
                      next.id === deal.stageId
                        ? { kind: "current" }
                        : { kind: "end" },
                    );
                  }
                }}
              >
                {stages.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Position">
              <select
                aria-label="Position"
                value={position.kind === "before" ? position.id : position.kind}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "current") setPosition({ kind: "current" });
                  else if (value === "end") setPosition({ kind: "end" });
                  else if (peers.some((item) => item.id === value))
                    setPosition({ kind: "before", id: value });
                }}
              >
                {stageId === deal.stageId && (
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
            {error && <Notice variant="error">{error}</Notice>}
            <Actions>
              <Button popoverTarget={id} popoverTargetAction="hide">
                Cancel
              </Button>
              <Button variant="primary" type="submit">
                Move deal
              </Button>
            </Actions>
          </form>
        )}
      </Popover>
    </>
  );
}
