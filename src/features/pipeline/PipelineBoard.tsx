import * as Board from "../../shared/ui/Board";
import { DealCard } from "./DealCard";
import { formatMoney, stages, type Deal } from "./model";
export type PipelineBoardProps = {
  deals: readonly Deal[];
  showClosed: boolean;
  onOpen: (deal: Deal) => void;
  onCreate: (stage: Deal["stage"]) => void;
};
export function PipelineBoard({
  deals,
  showClosed,
  onOpen,
  onCreate,
}: PipelineBoardProps) {
  return (
    <Board.Root>
      {stages
        .filter((stage) => showClosed || (stage !== "Won" && stage !== "Lost"))
        .map((stage, index) => {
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
              {items.map((deal) => (
                <DealCard key={deal.id} deal={deal} onOpen={onOpen} />
              ))}
              {!items.length && (
                <p className="column-empty">No deals in this stage</p>
              )}
            </Board.Column>
          );
        })}
    </Board.Root>
  );
}
