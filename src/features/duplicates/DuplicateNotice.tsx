import { useEffect, useState } from "react";
import { Notice } from "../../shared/ui/Notice";
import { useDebouncedValue } from "../../shared/hooks/useDebouncedValue";
import {
  checkDuplicates,
  type DuplicateMatch,
  type DuplicateProbe,
} from "./api";

type DuplicateNoticeProps = {
  workspaceId: string;
  probe: DuplicateProbe;
  /** Called when someone wants to look at one of the matches. */
  onOpen?: (match: DuplicateMatch) => void;
};

/** Warns, while a record is being typed, that something like it already exists. It never blocks saving. */
export function DuplicateNotice({ workspaceId, probe }: DuplicateNoticeProps) {
  const key = JSON.stringify(probe);
  const settled = useDebouncedValue(key, 500);
  const [found, setFound] = useState<{ key: string; items: DuplicateMatch[] }>({
    key: "",
    items: [],
  });
  const hasInput = !!(
    probe.name ||
    probe.domain ||
    probe.email ||
    probe.phone ||
    probe.emails?.length ||
    probe.phones?.length
  );

  useEffect(() => {
    if (!hasInput) return;
    const controller = new AbortController();
    checkDuplicates(
      workspaceId,
      JSON.parse(settled) as DuplicateProbe,
      controller.signal,
    ).then(
      (items) => setFound({ key: settled, items }),
      () => undefined,
    );
    return () => controller.abort();
    // `hasInput` follows `settled` closely enough; the request itself is keyed by `settled`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, settled]);

  const items = found.key === settled && hasInput ? found.items : [];
  if (!items.length) return null;
  return (
    <Notice variant="warning">
      This may already exist:{" "}
      {items.map((item, index) => (
        <span key={item.id}>
          {index > 0 && "; "}
          {item.name} ({item.reason.toLowerCase()})
        </span>
      ))}
      . You can still save, and merge duplicates later from the Duplicates page.
    </Notice>
  );
}
