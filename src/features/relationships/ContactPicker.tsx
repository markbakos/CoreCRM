import { useCallback } from "react";
import { RecordPicker } from "../../shared/ui/RecordPicker";
import { getContacts, type ContactRecord } from "./api";

export type ContactPickerProps = {
  workspaceId: string;
  value: string | null;
  knownName: string | null;
  onChange: (value: string | null, contact: ContactRecord | null) => void;
  disabled: boolean;
};
export function ContactPicker({
  workspaceId,
  value,
  knownName,
  onChange,
  disabled,
}: ContactPickerProps) {
  const load = useCallback(
    (query: string, after: string | null, signal: AbortSignal) =>
      getContacts(
        workspaceId,
        { q: query, sort: "asc", archived: "exclude" },
        after,
        signal,
      ),
    [workspaceId],
  );
  return (
    <RecordPicker
      label="Contact"
      noneLabel="No contact"
      searchPlaceholder="Search contacts…"
      emptyMessage="No matching contacts."
      selected={value ? { id: value, name: knownName } : null}
      load={load}
      disabled={disabled}
      onChange={(item) => onChange(item?.id ?? null, item)}
    />
  );
}
