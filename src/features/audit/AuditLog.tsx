import { useCallback, useState } from "react";
import { useCursorPage } from "../../shared/hooks/useCursorPage";
import { Button } from "../../shared/ui/Button";
import { ButtonLink } from "../../shared/ui/ButtonLink";
import * as Collection from "../../shared/ui/Collection";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { InlineField } from "../../shared/ui/ToolbarFields";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Section } from "../../shared/ui/Stack";
import { auditCsvUrl, listAuditEvents } from "./api";
import { auditFamilies, eventLabel, eventSummary } from "./describe";

/** A record of who changed access, settings and what leaves the workspace. Owners and admins. */
export function AuditLog({
  workspaceId,
  canView,
}: {
  workspaceId: string;
  canView: boolean;
}) {
  const [family, setFamily] = useState("");
  const load = useCallback(
    (after: string | null, signal: AbortSignal) =>
      listAuditEvents(workspaceId, family, after, signal),
    [workspaceId, family],
  );
  const page = useCursorPage(`${workspaceId}:${family}`, load);

  if (!canView)
    return (
      <Notice variant="info">
        Only owners and admins can read the audit log.
      </Notice>
    );
  const items = page.data?.items ?? [];
  return (
    <Section aria-labelledby="audit-title">
      <h2 id="audit-title">Audit log</h2>
      <Hint>
        Who changed access, settings and data leaving this workspace, newest
        first. Entries are kept for 400 days and cannot be edited.
      </Hint>
      <Collection.Toolbar>
        <InlineField label="Show">
          <select
            value={family}
            onChange={(event) => setFamily(event.target.value)}
          >
            {auditFamilies.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </InlineField>
        <ButtonLink href={auditCsvUrl(workspaceId, family)} download>
          Download as spreadsheet
        </ButtonLink>
        <Button onClick={page.refresh}>Refresh</Button>
      </Collection.Toolbar>
      {page.isLoading && <StatusMessage>Loading the log…</StatusMessage>}
      {page.error && (
        <ErrorState message={page.error.message} onRetry={page.refresh} />
      )}
      {page.data && (
        <>
          <DataTable
            caption="Audit log"
            items={items}
            getId={(event) => event.id}
            empty={
              <EmptyState
                title="Nothing recorded yet"
                description="Changes to keys, webhooks, people and settings appear here."
              />
            }
            columns={[
              {
                id: "when",
                header: "When",
                render: (event) => new Date(event.occurredAt).toLocaleString(),
              },
              {
                id: "who",
                header: "Who",
                render: (event) =>
                  event.apiKeyName
                    ? `${event.actorName ?? "Someone"}, with key “${event.apiKeyName}”`
                    : (event.actorName ?? "Someone"),
              },
              { id: "event", header: "What", render: eventLabel },
              { id: "detail", header: "Details", render: eventSummary },
            ]}
          />
          {items.length > 0 && (
            <Collection.Pagination
              canPrevious={page.canPrevious}
              canNext={!!page.data.nextCursor}
              onPrevious={page.previous}
              onNext={page.next}
            >
              Page {page.page}
            </Collection.Pagination>
          )}
        </>
      )}
    </Section>
  );
}
