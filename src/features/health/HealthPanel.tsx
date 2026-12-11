import { useCallback } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section } from "../../shared/ui/Stack";
import { getHealth, type Health } from "./api";

const when = (value: string) => new Date(value).toLocaleString();
const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
// A waiting job two minutes late means nothing is picking jobs up.
const stuckAfterSeconds = 120;

/** What an owner or admin checks when something should have happened and did not. */
export function HealthPanel({ workspaceId }: { workspaceId: string }) {
  const load = useCallback(
    (signal: AbortSignal) => getHealth(workspaceId, signal),
    [workspaceId],
  );
  const health = useLoad(load);

  return (
    <Section aria-labelledby="health-title">
      <h2 id="health-title">Health</h2>
      <Hint>
        Whether reminders, email and imports are being worked through.
      </Hint>
      {health.state.status === "loading" && (
        <StatusMessage>Loading…</StatusMessage>
      )}
      {health.state.status === "error" && (
        <ErrorState message={health.state.message} onRetry={health.reload} />
      )}
      {health.state.status === "ready" && (
        <>
          <HealthDetails value={health.state.value} />
          <Actions>
            <Button onClick={health.reload}>Refresh</Button>
          </Actions>
        </>
      )}
    </Section>
  );
}

function HealthDetails({ value }: { value: Health }) {
  const { jobs, mail, dataCheck } = value;
  const stuck =
    jobs.overdueSeconds !== null && jobs.overdueSeconds > stuckAfterSeconds;
  return (
    <>
      {stuck ? (
        <Notice variant="error">
          Background work is {Math.round((jobs.overdueSeconds ?? 0) / 60)}{" "}
          minutes behind. The server may have stopped or lost its database
          connection. Reminders and email wait until it runs again.
        </Notice>
      ) : (
        <Notice variant="success">
          Background work is running.{" "}
          {plural(jobs.queued, "job is", "jobs are")} waiting and {jobs.running}{" "}
          running.
        </Notice>
      )}
      {jobs.failed > 0 && (
        <Notice variant="warning">
          {plural(jobs.failed, "job has", "jobs have")} failed after several
          tries. Owners and admins can retry them from the jobs list.
        </Notice>
      )}
      {jobs.recentFailures.length > 0 && (
        <DataTable
          caption="Recent failures"
          empty={<EmptyState title="No failures" />}
          items={jobs.recentFailures}
          getId={(failure) => `${failure.kind}:${failure.finishedAt}`}
          columns={[
            { id: "kind", header: "Job", render: (f) => f.kind },
            {
              id: "at",
              header: "When",
              render: (f) => (f.finishedAt ? when(f.finishedAt) : ""),
            },
            { id: "why", header: "Why", render: (f) => f.lastError ?? "" },
          ]}
        />
      )}
      <Notice variant={mail.failedLast24h ? "warning" : "info"}>
        {mail.configured
          ? `Email is on: ${mail.sentLast24h} sent and ${mail.failedLast24h} failed in the last 24 hours.${
              mail.lastError ? ` Last error: ${mail.lastError}` : ""
            }`
          : "Email is off. Nothing is sent by email."}
      </Notice>
      <Notice variant="info">
        {plural(value.push.devices, "device is", "devices are")} set up for push
        notifications.{" "}
        {plural(value.imports.active, "import is", "imports are")} in progress.
        Database version {value.schemaVersion}.
      </Notice>
      {dataCheck ? (
        <>
          <Notice variant={dataCheck.problems ? "warning" : "success"}>
            Last data check {when(dataCheck.ranAt)}: {dataCheck.scanned} records
            checked,{" "}
            {dataCheck.problems
              ? plural(dataCheck.problems, "problem", "problems")
              : "no problems"}
            {dataCheck.complete ? "" : " (large workspace, partly checked)"}.
          </Notice>
          {dataCheck.examples.length > 0 && (
            <DataTable
              caption="Records with values that no longer fit their fields"
              empty={<EmptyState title="No problems" />}
              items={dataCheck.examples}
              getId={(e) => `${e.id}:${e.field}`}
              columns={[
                { id: "entity", header: "Record", render: (e) => e.entity },
                { id: "field", header: "Field", render: (e) => e.field },
                { id: "problem", header: "Problem", render: (e) => e.problem },
              ]}
            />
          )}
        </>
      ) : (
        <Notice variant="info">The nightly data check has not run yet.</Notice>
      )}
    </>
  );
}
