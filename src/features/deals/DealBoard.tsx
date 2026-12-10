import { GripVertical } from "lucide-react";
import { IconButton } from "../../shared/ui/Button";
import * as Board from "../../shared/ui/Board";
import * as Sortable from "../../shared/ui/Sortable";
import { DealCard } from "./DealCard";
import { DealMoveMenu } from "./DealMoveMenu";
import {
  dealsInStage,
  formatTotals,
  totalsByCurrency,
  type Deal,
  type DealMove,
  type Stage,
} from "./model";

type DealBoardProps = {
  stages: readonly Stage[];
  // Every stage a deal can be moved to, including stages hidden from the board.
  moveTargets: readonly Stage[];
  deals: readonly Deal[];
  onMove: (move: DealMove, stageName: string) => boolean;
  onOpen: (deal: Deal) => void;
  onCreate: (stageId: string) => void;
  /** Short lines shown on each card, such as the values of pinned fields. */
  cardDetails?: (deal: Deal) => readonly string[];
};

export function DealBoard({
  stages,
  moveTargets,
  deals,
  onOpen,
  onCreate,
  onMove,
  cardDetails,
}: DealBoardProps) {
  const groups = stages.map((stage) => ({
    id: stage.id,
    itemIds: dealsInStage(deals, stage.id).map((deal) => deal.id),
  }));
  return (
    <Sortable.Root
      groups={groups}
      renderOverlay={(id) => {
        const deal = deals.find((item) => item.id === id);
        return deal ? (
          <DealCard
            deal={deal}
            details={cardDetails?.(deal)}
            onOpen={() => {}}
          />
        ) : null;
      }}
      onMove={({ itemId, groupId, beforeId }) => {
        const stage = stages.find((item) => item.id === groupId);
        return stage
          ? onMove({ id: itemId, stageId: stage.id, beforeId }, stage.name)
          : false;
      }}
    >
      <Board.Root>
        {stages.map((stage, index) => {
          const items = dealsInStage(deals, stage.id);
          return (
            <Board.Column
              key={stage.id}
              title={stage.name}
              count={items.length}
              summary={formatTotals(totalsByCurrency(items))}
              indicator={
                <span
                  className={`stage-dot stage-${index % 6}`}
                  aria-hidden="true"
                />
              }
              action={
                <Board.AddItemButton
                  aria-label={`Add deal to ${stage.name}`}
                  onClick={() => onCreate(stage.id)}
                />
              }
            >
              <Sortable.Group groupId={stage.id}>
                {items.map((deal, position) => (
                  <Sortable.Item
                    key={deal.id}
                    itemId={deal.id}
                    groupId={stage.id}
                    index={position}
                    label={deal.title}
                  >
                    {({ handleRef }) => (
                      <DealCard
                        deal={deal}
                        details={cardDetails?.(deal)}
                        onOpen={onOpen}
                      >
                        <DealMoveMenu
                          deal={deal}
                          deals={deals}
                          stages={moveTargets}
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
