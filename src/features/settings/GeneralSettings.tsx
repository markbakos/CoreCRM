import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useUnsavedGuard } from "../../shared/hooks/useUnsavedGuard";
import { Button } from "../../shared/ui/Button";
import { CurrencySelect } from "../../shared/ui/CurrencySelect";
import { Form, FormField } from "../../shared/ui/FormField";
import type { DealsApi, WorkspaceSettings } from "../deals";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions } from "../../shared/ui/Stack";

type GeneralSettingsProps = {
  api: DealsApi;
  settings: WorkspaceSettings;
  onSaved: () => void;
};

export function GeneralSettings({
  api,
  settings,
  onSaved,
}: GeneralSettingsProps) {
  const canEdit = settings.role !== "member";
  const [name, setName] = useState(settings.name);
  const [currency, setCurrency] = useState(settings.defaultCurrency);
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const { isPending, submit } = useAsyncSubmit();
  const isDirty =
    name !== settings.name || currency !== settings.defaultCurrency;
  useUnsavedGuard(isDirty, isPending);
  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        setIsSaved(false);
        const done = await submit(async () => {
          try {
            await api.updateSettings({
              name: name.trim(),
              defaultCurrency: currency,
            });
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error ? failure.message : "Could not save.",
            );
            return false;
          }
        });
        if (done) {
          setIsSaved(true);
          onSaved();
        }
      }}
    >
      <h2>Workspace</h2>
      <FormField label="Workspace name">
        <input
          required
          maxLength={100}
          disabled={!canEdit || isPending}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <FormField
        label="Default currency"
        hint="New deals start in this currency. Each deal can use its own, and totals are always shown per currency."
      >
        <CurrencySelect
          disabled={!canEdit || isPending}
          value={currency}
          onValueChange={setCurrency}
        />
      </FormField>
      {!canEdit && (
        <Hint>Only workspace owners and admins can change these settings.</Hint>
      )}
      {error && <Notice variant="error">{error}</Notice>}
      {isSaved && !isDirty && (
        <Notice variant="success">Settings saved.</Notice>
      )}
      {canEdit && (
        <Actions>
          <Button
            variant="primary"
            type="submit"
            disabled={!isDirty || isPending}
          >
            {isPending ? "Saving…" : "Save settings"}
          </Button>
        </Actions>
      )}
    </Form>
  );
}
