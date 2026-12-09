import { useCallback, useEffect, useRef, useState } from "react";
import { RequestError } from "../../shared/lib/apiRequest";
import { getSession, type Session } from "./api";

export type SessionState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "ready"; session: Session }
  | { status: "error"; message: string };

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
        if (request.signal.aborted) return;
        if (error instanceof RequestError && error.status === 401) {
          setState({ status: "signedOut" });
        } else if (error instanceof RequestError && error.status === 403) {
          setState({
            status: "error",
            message:
              "Your account has no active workspace membership. Ask your workspace owner for access.",
          });
        } else {
          setState({
            status: "error",
            message:
              error instanceof RequestError
                ? error.message
                : "Could not load your session. Refresh and try again.",
          });
        }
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

  return { state, reload, clear };
}
