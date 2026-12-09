import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { AuthenticatedApp } from "./AuthenticatedApp";
const App =
  import.meta.env.MODE === "demo"
    ? lazy(() => import("./App").then((module) => ({ default: module.App })))
    : AuthenticatedApp;
import "../shared/ui/tokens.css";
import "../shared/ui/base.css";
import "./styles.css";
const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing");

async function start(container: HTMLElement) {
  const reactRoot = createRoot(container);
  // The browser-only build opens its own database before anything is shown.
  // Written inline so ordinary builds leave the database code out entirely.
  if (import.meta.env.MODE === "browser") {
    const { startLocalMode } = await import("../local/start");
    const outcome = await startLocalMode().catch(() => "failed" as const);
    if (outcome !== "ready") {
      const { LocalStartNotice } = await import("../local/LocalStartNotice");
      reactRoot.render(<LocalStartNotice outcome={outcome} />);
      return;
    }
  }
  reactRoot.render(
    <StrictMode>
      <Suspense fallback={<p role="status">Loading CoreCRM…</p>}>
        <App />
      </Suspense>
    </StrictMode>,
  );
}
void start(root);
