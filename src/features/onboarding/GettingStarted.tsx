import { useEffect, useMemo, useState } from "react";
import { isLocalMode } from "../../shared/lib/appMode";
import { Button } from "../../shared/ui/Button";
import { getWorkspaceProgress, type WorkspaceProgress } from "./api";
import { buildChecklist } from "./checklist";
import { useDismissed } from "./useDismissed";
import { Hint } from "../../shared/ui/Notice";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";

type GettingStartedProps = {
  workspaceId: string;
  userId: string;
  workspaceName: string;
  role: "owner" | "admin" | "member";
  // Changes whenever the page should look again, e.g. after a deal is created.
  revision: number;
};

export function GettingStarted({
  workspaceId,
  userId,
  workspaceName,
  role,
  revision,
}: GettingStartedProps) {
  const { dismissed, dismiss } = useDismissed(
    `corecrm:getting-started:${userId}:${workspaceId}`,
  );
  const [progress, setProgress] = useState<WorkspaceProgress | null>(null);
  useEffect(() => {
    if (dismissed || role === "member") return;
    const controller = new AbortController();
    getWorkspaceProgress(workspaceId, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setProgress(value);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [workspaceId, dismissed, role, revision]);
  const steps = useMemo(
    () =>
      progress
        ? buildChecklist(progress, workspaceId, { includeTeam: !isLocalMode })
        : [],
    [progress, workspaceId],
  );
  if (dismissed) return null;

  if (role === "member")
    return (
      <section className="getting-started" aria-label="Welcome">
        <div>
          <h2>Welcome to {workspaceName}</h2>
          <p>
            You can add companies, contacts and deals, and move deals along the
            pipeline. Your teammates see your changes straight away.
          </p>
        </div>
        <Button onClick={dismiss}>Got it</Button>
      </section>
    );

  if (!progress) return null;
  const doneCount = steps.filter((step) => step.isDone).length;
  const allDone = doneCount === steps.length;
  return (
    <section
      className="getting-started"
      aria-labelledby="getting-started-title"
    >
      <div>
        <h2 id="getting-started-title">
          {allDone ? "You are all set" : "Getting started"}
        </h2>
        <p>
          {allDone
            ? "Everything on the list is done. You can hide this."
            : `${doneCount} of ${steps.length} done. Do these in any order.`}
        </p>
        <ol className="checklist">
          {steps.map((step) => (
            <li key={step.id} data-done={step.isDone}>
              <span aria-hidden="true">{step.isDone ? "✓" : "○"}</span>
              <a href={step.href}>{step.label}</a>
              <small>
                {step.isDone ? <VisuallyHidden>Done. </VisuallyHidden> : null}
                {step.hint}
              </small>
            </li>
          ))}
        </ol>
        <Hint>
          Already have a spreadsheet?{" "}
          <a href={`#data?workspace=${workspaceId}`}>Import it</a>.
        </Hint>
      </div>
      <Button onClick={dismiss}>{allDone ? "Hide" : "Hide for now"}</Button>
    </section>
  );
}
