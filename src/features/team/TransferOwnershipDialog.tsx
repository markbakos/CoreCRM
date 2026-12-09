import { useState } from "react";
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

export type TransferOwnershipDialogProps = {
  api: TeamApi;
  target: TeamMember;
  onTransferred: () => void;
  onClose: () => void;
};

export function TransferOwnershipDialog({
  api,
  target,
  onTransferred,
  onClose,
}: TransferOwnershipDialogProps) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  return (
    <EditorDialog
      title={`Make ${target.name} the owner`}
      isDirty={password !== ""}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          const done = await submit(async () => {
            try {
              await api.transferOwnership(target.userId, password);
              return true;
            } catch (failure) {
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Could not transfer.",
              );
              return false;
            }
          });
          if (done) {
            onTransferred();
            onClose();
          }
        }}
      >
        <EditorContent>
          <p>
            {target.name} becomes the only owner and can manage everyone,
            including you. You stay on as an admin. Only the new owner can
            change this back.
          </p>
          <FormField label="Your password">
            <input
              type="password"
              required
              autoComplete="current-password"
              disabled={isPending}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </FormField>
        </EditorContent>
        <EditorFooter error={error}>
          <Button
            variant="primary"
            type="submit"
            disabled={isPending || !password}
          >
            {isPending ? "Transferring…" : "Transfer ownership"}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
