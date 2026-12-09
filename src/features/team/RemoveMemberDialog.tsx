import { useEffect, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField } from "../../shared/ui/FormField";
import type { TeamApi } from "./api";
import type { TeamMember } from "./TeamPanel";

export type RemoveMemberDialogProps = {
  api: TeamApi;
  target: TeamMember;
  isSelf: boolean;
  candidates: readonly TeamMember[];
  onRemoved: () => void;
  onClose: () => void;
};

export function RemoveMemberDialog({
  api,
  target,
  isSelf,
  candidates,
  onRemoved,
  onClose,
}: RemoveMemberDialogProps) {
  const [owned, setOwned] = useState<number | null>(null);
  const [reassignTo, setReassignTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  useEffect(() => {
    const controller = new AbortController();
    api.countOwnedDeals(target.userId).then(
      (count) => {
        if (!controller.signal.aborted) setOwned(count);
      },
      () => {
        if (!controller.signal.aborted) setOwned(0);
      },
    );
    return () => controller.abort();
  }, [api, target.userId]);
  const verb = isSelf ? "Leave workspace" : "Remove member";
  return (
    <EditorDialog
      title={isSelf ? "Leave this workspace" : `Remove ${target.name}`}
      isDirty={false}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          const removed = await submit(async () => {
            try {
              await api.removeMember(target.userId, reassignTo || null);
              return true;
            } catch (failure) {
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Could not remove.",
              );
              return false;
            }
          });
          if (removed) {
            onRemoved();
            onClose();
          }
        }}
      >
        <EditorContent>
          <p>
            {isSelf
              ? "You will lose access to this workspace immediately."
              : `${target.name} will lose access immediately. Their records, notes and history stay.`}
          </p>
          {owned === null ? (
            <p role="status">Checking their deals…</p>
          ) : owned > 0 ? (
            <>
              <p>
                {isSelf ? "You own" : `${target.name} owns`} {owned} open{" "}
                {owned === 1 ? "deal" : "deals"}.
              </p>
              <FormField label="Give these deals to">
                <select
                  disabled={isPending}
                  value={reassignTo}
                  onChange={(event) => setReassignTo(event.target.value)}
                >
                  <option value="">Leave them unassigned</option>
                  {candidates.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.name}
                    </option>
                  ))}
                </select>
              </FormField>
            </>
          ) : (
            <p>No open deals are assigned.</p>
          )}
        </EditorContent>
        <EditorFooter error={error}>
          <Button
            variant="primary"
            type="submit"
            disabled={isPending || owned === null}
          >
            {isPending ? "Working…" : verb}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
