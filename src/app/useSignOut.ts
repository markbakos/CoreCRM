import { useRef, useState } from "react";
import { signOut } from "../features/auth";
import { canNavigate } from "../shared/lib/navigationGuard";

/** Signs out once at a time, refusing while there are unsaved edits. */
export function useSignOut(onSignedOut: () => void) {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isPending = useRef(false);

  async function handleSignOut() {
    if (isPending.current || !canNavigate()) return;
    isPending.current = true;
    setIsSigningOut(true);
    setError(null);
    try {
      await signOut();
      onSignedOut();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not sign out. Try again.",
      );
    } finally {
      isPending.current = false;
      setIsSigningOut(false);
    }
  }
  return { isSigningOut, error, handleSignOut };
}
