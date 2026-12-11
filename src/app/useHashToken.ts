import { useEffect, useState } from "react";

// A secret that travels in the URL fragment is never sent to a server. It is read once and
// removed from the address bar and history so it is not shared or reused.
export function createHashTokenHook(prefix: string) {
  const shape = /^[A-Za-z0-9_-]{43}$/;
  function takeFromLocation() {
    if (!location.hash.startsWith(prefix)) return null;
    const token = location.hash.slice(prefix.length);
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
    return shape.test(token) ? token : null;
  }
  const initialToken = takeFromLocation();
  return function useHashToken() {
    const [token, setToken] = useState<string | null>(initialToken);
    useEffect(() => {
      function handle() {
        const next = takeFromLocation();
        if (next) setToken(next);
      }
      window.addEventListener("hashchange", handle);
      return () => window.removeEventListener("hashchange", handle);
    }, []);
    return { token, clear: () => setToken(null) };
  };
}
