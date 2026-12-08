import type { MutationResult } from "../../shared/lib/mutationResult";
import { GripVertical } from "lucide-react";
import { IconButton } from "../../shared/ui/Button";
import { DealMoveMenu } from "./DealMoveMenu";
import * as Board from "../../shared/ui/Board";
import * as Sortable from "../../shared/ui/Sortable";
import { DealCard } from "./DealCard";
import { formatMoney, stages, type Deal, type DealMove } from "./model";
export type PipelineBoardProps = {
  deals: readonly Deal[];
  showClosed: boolean;
  onMove: (move: DealMove) => MutationResult;
  onOpen: (deal: Deal) => void;
  onCreate: (stage: Deal["stage"]) => void;
};
export function PipelineBoard({
  deals,
  showClosed,
  onOpen,
  onCreate,
  onMove,
}: PipelineBoardProps) {
  const visibleStages = stages.filter(
    (stage) => showClosed || (stage !== "Won" && stage !== "Lost"),
  );
  const groups = visibleStages.map((stage) => ({
    id: stage,
    itemIds: deals
      .filter((deal) => deal.stage === stage)
      .map((deal) => deal.id),
  }));
  return (
    <Sortable.Root
      groups={groups}
      renderOverlay={(id) => {
        const deal = deals.find((item) => item.id === id);
        return deal ? <DealCard deal={deal} onOpen={() => {}} /> : null;
      }}
      onMove={({ itemId, groupId, beforeId }) => {
        const stage = stages.find((item) => item === groupId);
        return stage ? onMove({ id: itemId, stage, beforeId }).ok : false;
      }}
    >
      <Board.Root>
        {visibleStages.map((stage, index) => {
          const items = deals.filter((deal) => deal.stage === stage);
          return (
            <Board.Column
              key={stage}
              title={stage}
              count={items.length}
              summary={formatMoney(
                items.reduce((total, deal) => total + deal.amount, 0),
              )}
              indicator={
                <span
                  className={`stage-dot stage-${index}`}
                  aria-hidden="true"
                />
              }
              action={
                <Board.AddItemButton
                  aria-label={`Add deal to ${stage}`}
                  onClick={() => onCreate(stage)}
                />
              }
            >
              <Sortable.Group groupId={stage}>
                {items.map((deal, index) => (
                  <Sortable.Item
                    key={deal.id}
                    itemId={deal.id}
                    groupId={stage}
                    index={index}
                    label={deal.title}
                  >
                    {({ handleRef }) => (
                      <DealCard deal={deal} onOpen={onOpen}>
                        <DealMoveMenu
                          deal={deal}
                          deals={deals}
                          onMove={onMove}
                        />
                        <IconButton
                          ref={handleRef}
                          className="drag-handle"
                          aria-label={`Drag ${deal.title}`}
                          title="Drag to move"
                        >
                          <GripVertical size={14} aria-hidden="true" />
                        </IconButton>
                      </DealCard>
                    )}
                  </Sortable.Item>
                ))}
                {!items.length && (
                  <p className="column-empty">No deals in this stage</p>
                )}
              </Sortable.Group>
            </Board.Column>
          );
        })}
      </Board.Root>
    </Sortable.Root>
  );
}
