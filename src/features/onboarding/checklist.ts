import type { WorkspaceProgress } from "./api";

export type ChecklistStep = {
  id: "company" | "contact" | "deal" | "teammate";
  label: string;
  hint: string;
  href: string;
  isDone: boolean;
};

// Completion comes from what exists in the workspace, so it can never drift
// out of date and survives reloads, other devices and other people's work.
export function buildChecklist(
  progress: WorkspaceProgress,
  workspaceId: string,
  options: { includeTeam?: boolean } = {},
): ChecklistStep[] {
  const workspace = `workspace=${workspaceId}`;
  const steps: ChecklistStep[] = [
    {
      id: "company",
      label: "Add a company",
      hint: "The organisations you sell to.",
      href: `#companies?${workspace}`,
      isDone: progress.companies > 0,
    },
    {
      id: "contact",
      label: "Add a contact",
      hint: "The people you talk to.",
      href: `#contacts?${workspace}`,
      isDone: progress.contacts > 0,
    },
    {
      id: "deal",
      label: "Create your first deal",
      hint: "Use New deal on the board below.",
      href: `#pipeline?${workspace}`,
      isDone: progress.deals > 0,
    },
  ];
  if (options.includeTeam ?? true)
    steps.push({
      id: "teammate",
      label: "Invite a teammate",
      hint: "They get a private link; nothing is emailed.",
      href: `#settings?section=team&${workspace}`,
      isDone: progress.members > 1 || progress.pendingInvitations > 0,
    });
  return steps;
}
