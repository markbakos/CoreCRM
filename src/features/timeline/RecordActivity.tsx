import { RecordTasks } from "../tasks";
import { Section, Stack } from "../../shared/ui/Stack";
import { RecordTimeline } from "./RecordTimeline";
import type { RecordType } from "./model";

type RecordActivityProps = {
  workspaceId: string;
  currentUserId: string;
  canEditAnyNote: boolean;
  record: { type: RecordType; id: string };
  recordName: string;
};

/** Everything that is to be done and everything that has happened on one record. */
export function RecordActivity({
  workspaceId,
  currentUserId,
  canEditAnyNote,
  record,
  recordName,
}: RecordActivityProps) {
  return (
    <Stack gap="lg" className="record-activity">
      <Section aria-labelledby={`tasks-${record.id}`}>
        <h3 id={`tasks-${record.id}`}>Tasks</h3>
        <RecordTasks
          workspaceId={workspaceId}
          currentUserId={currentUserId}
          record={record}
          recordName={recordName}
        />
      </Section>
      <Section aria-labelledby={`timeline-${record.id}`}>
        <h3 id={`timeline-${record.id}`}>Timeline</h3>
        <RecordTimeline
          workspaceId={workspaceId}
          record={record}
          currentUserId={currentUserId}
          canEditAnyNote={canEditAnyNote}
        />
      </Section>
    </Stack>
  );
}
