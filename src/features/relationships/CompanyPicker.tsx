import { useCallback, useEffect, useState } from "react";
import { RecordPicker } from "../../shared/ui/RecordPicker";
import { getCompanies, getCompany, type CompanyRecord } from "./api";

type CompanyPickerProps = {
  workspaceId: string;
  value: string | null;
  // The name is known when the record already carries it (for example a deal).
  knownName?: string | null;
  onChange: (value: string | null, company: CompanyRecord | null) => void;
  disabled: boolean;
};
export function CompanyPicker({
  workspaceId,
  value,
  knownName,
  onChange,
  disabled,
}: CompanyPickerProps) {
  const [looked, setLooked] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [hasLookupFailed, setHasLookupFailed] = useState(false);
  const hasName = !!value && !!knownName;
  useEffect(() => {
    if (!value || hasName) return;
    const controller = new AbortController();
    setHasLookupFailed(false);
    void getCompany(workspaceId, value, controller.signal).then(
      (item) => {
        if (!controller.signal.aborted)
          setLooked({ id: item.id, name: item.name });
      },
      () => {
        if (!controller.signal.aborted) setHasLookupFailed(true);
      },
    );
    return () => controller.abort();
  }, [workspaceId, value, hasName]);
  const load = useCallback(
    (query: string, after: string | null, signal: AbortSignal) =>
      getCompanies(
        workspaceId,
        { q: query, sort: "asc", archived: "exclude" },
        after,
        signal,
      ),
    [workspaceId],
  );
  const name = hasName ? knownName : looked?.id === value ? looked.name : null;
  return (
    <RecordPicker
      label="Company"
      noneLabel="No company"
      searchPlaceholder="Search companies…"
      emptyMessage="No matching companies."
      selected={value ? { id: value, name } : null}
      hasLookupFailed={hasLookupFailed}
      load={load}
      disabled={disabled}
      onChange={(item) => onChange(item?.id ?? null, item)}
    />
  );
}
