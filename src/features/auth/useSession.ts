import { useCallback, useEffect, useRef, useState } from "react";
import { RequestError } from "../../shared/lib/apiRequest";
import { getSession, type Session } from "./api";

export type SessionState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "ready"; session: Session }
  | { status: "error"; message: string };

function toFailureState(error: unknown): SessionState {
  if (error instanceof RequestError && error.status === 401)
    return { status: "signedOut" };
  if (error instanceof RequestError && error.status === 403)
    return {
      status: "error",
      message:
        "Your account has no active workspace membership. Ask your workspace owner for access.",
    };
  return {
    status: "error",
    message:
      error instanceof RequestError
        ? error.message
        : "Could not load your session. Refresh and try again.",
  };
}

export function useSession() {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setState({ status: "loading" });

    getSession(request.signal)
      .then((session) => {
        if (!request.signal.aborted) setState({ status: "ready", session });
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setState(toFailureState(error));
      });

    return () => {
      request.abort();
      if (controller.current === request) controller.current = null;
    };
  }, [revision]);

  const reload = useCallback(() => {
    controller.current?.abort();
    setState({ status: "loading" });
    setRevision((value) => value + 1);
  }, []);
  // Replaces the session without a loading state, for changes the user just made.
  const refresh = useCallback(() => {
    getSession().then(
      (session) => setState({ status: "ready", session }),
      (error: unknown) => {
        // A network blip keeps the current session; only access changes replace it.
        if (
          error instanceof RequestError &&
          (error.status === 401 || error.status === 403)
        )
          setState(toFailureState(error));
      },
    );
  }, []);
  const clear = useCallback(() => {
    controller.current?.abort();
    setState({ status: "signedOut" });
  }, []);

  useEffect(() => {
    let request: AbortController | null = null;
    function revalidate() {
      if (document.visibilityState !== "visible") return;
      request?.abort();
      const current = new AbortController();
      request = current;
      getSession(current.signal).then(
        (session) => {
          if (current.signal.aborted) return;
          setState((previous) =>
            previous.status === "ready" &&
            previous.session.user.id === session.user.id
              ? previous
              : { status: "ready", session },
          );
        },
        (error: unknown) => {
          if (current.signal.aborted) return;
          if (error instanceof RequestError && error.status === 401)
            setState((previous) =>
              previous.status === "ready" ? { status: "signedOut" } : previous,
            );
        },
      );
    }
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      request?.abort();
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  return { state, reload, clear, refresh };
}
