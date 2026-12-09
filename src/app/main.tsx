import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { AuthenticatedApp } from "./AuthenticatedApp";
const App =
  import.meta.env.MODE === "demo"
    ? lazy(() => import("./App").then((module) => ({ default: module.App })))
    : AuthenticatedApp;
import "./styles.css";
const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing");
createRoot(root).render(
  <StrictMode>
    <Suspense fallback={<p role="status">Loading CoreCRM…</p>}>
      <App />
    </Suspense>
  </StrictMode>,
);
