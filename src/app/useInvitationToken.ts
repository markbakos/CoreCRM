import { useEffect, useState } from "react";

const prefix = "#join=";
const shape = /^[A-Za-z0-9_-]{43}$/;

// The secret travels in the URL fragment, which is never sent to a server. It is
// read once and removed from the address bar and history so it is not shared or reused.
function takeFromLocation() {
  if (!location.hash.startsWith(prefix)) return null;
  const token = location.hash.slice(prefix.length);
  history.replaceState(history.state, "", location.pathname + location.search);
  return shape.test(token) ? token : null;
}
const initialToken = takeFromLocation();

export function useInvitationToken() {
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
}
