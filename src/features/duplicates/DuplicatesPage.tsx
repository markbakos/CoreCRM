import { useCallback, useState } from "react";
import { GitMerge } from "lucide-react";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Hint, StatusMessage } from "../../shared/ui/Notice";
import { PageHeading } from "../../shared/ui/PageHeading";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";
import { InlineField } from "../../shared/ui/ToolbarFields";
import { useToast } from "../../shared/ui/Toast";
import { getFields, getMemberRefs } from "../fields";
import {
  getDuplicateGroups,
  getRecentMerges,
  mergeRecords,
  undoMerge,
  type DuplicateRecord,
  type MergeEntity,
} from "./api";
import { MergeDialog } from "./MergeDialog";

type DuplicatesPageProps = { workspaceId: string };

const describe = (entity: MergeEntity, record: DuplicateRecord) =>
  [
    entity === "company" ? record.domain : record.email,
    entity === "company" ? record.industry : record.companyName,
  ]
    .filter((part): part is string => typeof part === "string" && part !== "")
    .join(" · ") || "No other details";

/** Finds records that look like the same thing and lets someone merge them. */
export function DuplicatesPage({ workspaceId }: DuplicatesPageProps) {
  const toast = useToast();
  const [entity, setEntity] = useState<MergeEntity>("company");
  const [keepIds, setKeepIds] = useState<Record<string, string>>({});
  const [merging, setMerging] = useState<{
    survivor: DuplicateRecord;
    merged: DuplicateRecord;
  } | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [groups, recent, fields, members] = await Promise.all([
        getDuplicateGroups(workspaceId, entity, signal),
        getRecentMerges(workspaceId, entity, signal),
        getFields(workspaceId, { entity }, signal),
        getMemberRefs(workspaceId, signal),
      ]);
      return { groups, recent, fields, members };
    },
    [workspaceId, entity],
  );
  const { state, reload } = useLoad(load);

  const [undoing, setUndoing] = useState<string | null>(null);
  async function handleUndo(mergeId: string) {
    setUndoing(mergeId);
    try {
      await undoMerge(workspaceId, mergeId);
      toast({ message: "Merge undone." });
      reload();
    } catch (caught) {
      toast({
        message: caught instanceof Error ? caught.message : "Could not undo.",
      });
    } finally {
      setUndoing(null);
    }
  }

  return (
    <>
      <PageHeading
        title="Duplicates"
        icon={<GitMerge size={18} aria-hidden="true" />}
      />
      <Surface>
        <Stack gap="lg">
          <Actions>
            <InlineField label="Look for duplicate">
              <select
                value={entity}
                onChange={(event) =>
                  setEntity(event.target.value as MergeEntity)
                }
              >
                <option value="company">companies</option>
                <option value="contact">contacts</option>
              </select>
            </InlineField>
          </Actions>
          {state.status === "loading" && (
            <StatusMessage>Looking for duplicates…</StatusMessage>
          )}
          {state.status === "error" && (
            <ErrorState message={state.message} onRetry={reload} />
          )}
          {state.status === "ready" && (
            <>
              {state.value.groups.length === 0 ? (
                <EmptyState title="No duplicates found">
                  <Hint>
                    {entity === "company"
                      ? "Companies are compared by website and by name."
                      : "Contacts are compared by email, phone number, and name within a company."}
                  </Hint>
                </EmptyState>
              ) : (
                state.value.groups.map((group) => {
                  const groupId = `${group.rule}:${group.key}`;
                  const chosen = keepIds[groupId];
                  const keepId = group.records.some((r) => r.id === chosen)
                    ? chosen
                    : group.records[0]!.id;
                  const kept =
                    group.records.find((r) => r.id === keepId) ??
                    group.records[0]!;
                  return (
                    <Section key={groupId} aria-label={group.reason}>
                      <h2>{group.reason}</h2>
                      <DataTable
                        caption={`${group.records.length} records that look alike`}
                        items={group.records}
                        getId={(record) => record.id}
                        empty={null}
                        columns={[
                          {
                            id: "keep",
                            header: "Keep",
                            render: (record) => (
                              <input
                                type="radio"
                                name={`keep-${groupId}`}
                                aria-label={`Keep ${record.name}`}
                                checked={record.id === keepId}
                                onChange={() =>
                                  setKeepIds({
                                    ...keepIds,
                                    [groupId]: record.id,
                                  })
                                }
                              />
                            ),
                          },
                          {
                            id: "name",
                            header: "Name",
                            render: (record) => record.name,
                          },
                          {
                            id: "details",
                            header: "Details",
                            render: (record) => describe(entity, record),
                          },
                        ]}
                      />
                      <Actions>
                        {group.records
                          .filter((record) => record.id !== keepId)
                          .map((record) => (
                            <Button
                              key={record.id}
                              onClick={() =>
                                setMerging({ survivor: kept, merged: record })
                              }
                            >
                              Merge {record.name} into {kept.name}…
                            </Button>
                          ))}
                      </Actions>
                    </Section>
                  );
                })
              )}
              {state.value.recent.length > 0 && (
                <Section aria-labelledby="recent-merges">
                  <h2 id="recent-merges">Recent merges</h2>
                  <Hint>A merge can be undone for 7 days.</Hint>
                  <DataTable
                    caption={`${state.value.recent.length} recent merges`}
                    items={state.value.recent}
                    getId={(merge) => merge.id}
                    empty={null}
                    columns={[
                      {
                        id: "what",
                        header: "Merge",
                        render: (merge) =>
                          `${merge.mergedName} into ${merge.survivorName}`,
                      },
                      {
                        id: "when",
                        header: "When",
                        render: (merge) =>
                          `${new Date(merge.mergedAt).toLocaleString()}${merge.mergedBy ? ` · ${merge.mergedBy}` : ""}`,
                      },
                      {
                        id: "undo",
                        header: "Undo",
                        render: (merge) => (
                          <Button
                            size="sm"
                            disabled={undoing === merge.id}
                            onClick={() => void handleUndo(merge.id)}
                          >
                            Undo merge
                          </Button>
                        ),
                      },
                    ]}
                  />
                </Section>
              )}
            </>
          )}
        </Stack>
      </Surface>
      {merging && state.status === "ready" && (
        <MergeDialog
          entity={entity}
          survivor={merging.survivor}
          merged={merging.merged}
          fields={state.value.fields}
          members={state.value.members}
          onMerge={async (pick) => {
            const result = await mergeRecords(workspaceId, {
              entity,
              survivorId: merging.survivor.id,
              mergedId: merging.merged.id,
              pick,
            });
            toast({
              message: `Merged ${merging.merged.name} into ${merging.survivor.name}.`,
              durationMs: 30_000,
              action: {
                label: "Undo",
                onAction: () => void handleUndo(result.mergeId),
              },
            });
            reload();
          }}
          onClose={() => setMerging(null)}
        />
      )}
    </>
  );
}
