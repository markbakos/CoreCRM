import { useRef, useState } from "react";

export function useAsyncSubmit() {
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function submit(action: () => boolean | Promise<boolean>) {
    if (pending.current) return false;
    pending.current = true;
    setIsPending(true);
    setSubmitError(null);
    try {
      return await action();
    } catch {
      setSubmitError("Could not save. Please try again.");
      return false;
    } finally {
      pending.current = false;
      setIsPending(false);
    }
  }

  return { isPending, submitError, submit };
}
