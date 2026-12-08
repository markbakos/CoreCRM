import { Avatar } from "../shared/ui/Avatar";
import { Button } from "../shared/ui/Button";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  Layers2,
  Columns3,
  ChartNoAxesCombined,
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Plus,
} from "lucide-react";
import {
  DealEditor,
  PipelinePage,
  useWorkspace,
  type Deal,
} from "../features/pipeline";
const InsightsPage = lazy(() => import("../features/insights/InsightsPage"));
export function App() {
  const { deals, error, saveDeal } = useWorkspace();
  const [page, setPage] = useState(() =>
    location.hash === "#insights" ? "insights" : "pipeline",
  );
  const [editing, setEditing] = useState<Deal | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const handleHash = () =>
      setPage(location.hash === "#insights" ? "insights" : "pipeline");
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, []);
  function handleCreate(stage: Deal["stage"] = "New") {
    setEditing({
      id: crypto.randomUUID(),
      title: "",
      company: "",
      contact: "",
      amount: 0,
      stage,
      owner: "Alex Morgan",
      nextAction: "",
      notes: "",
    });
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="#pipeline">
          <span className="brand-symbol">
            <Layers2 size={22} />
          </span>
          CoreCRM
        </a>
        <div className="workspace-label">
          <span className="workspace-icon">S</span>
          <span>
            Studio workspace<small>Local evaluation</small>
          </span>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Main navigation">
          <a
            href="#pipeline"
            aria-current={page === "pipeline" ? "page" : undefined}
          >
            <Columns3 size={18} /> Pipeline
            <span className="nav-count">
              {
                deals.filter(
                  (deal) => deal.stage !== "Won" && deal.stage !== "Lost",
                ).length
              }
            </span>
          </a>
          <a
            href="#insights"
            aria-current={page === "insights" ? "page" : undefined}
          >
            <ChartNoAxesCombined size={18} /> Insights
            <ArrowUpRight size={13} className="nav-tail" />
          </a>
        </nav>
        <Button className="sidebar-create" onClick={() => handleCreate()}>
          <Plus size={16} /> Create a deal
        </Button>
        <div className="sidebar-bottom">
          <div className="ownership-note">
            <span className="live-dot" />
            <strong>
              Your workspace.
              <br />
              Your relationships.
            </strong>
            <p>Start small. Build something lasting.</p>
          </div>
          <Button
            className="help-button"
            onClick={() => setShowHelp(!showHelp)}
            aria-expanded={showHelp}
          >
            <CircleHelp size={17} /> About this workspace
          </Button>
          <div className="profile">
            <Avatar name="Alex Morgan" className="profile-avatar" />
            <span>
              Alex Morgan<small>Evaluation owner</small>
            </span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span>{" "}
            <strong>{page === "pipeline" ? "Pipeline" : "Insights"}</strong>
          </div>
          <span className="local-badge">
            <span className="live-dot" /> Local workspace
          </span>
        </header>
        <main id="main">
          <div className="evaluation-banner">
            <span>
              Make yourself at home. This workspace uses fictional data saved in
              this browser.
            </span>
            <Button onClick={() => setShowHelp(!showHelp)}>
              How it works <ArrowUpRight size={13} />
            </Button>
          </div>
          {showHelp && (
            <section className="help-panel">
              <h2>A place to try your workflow</h2>
              <p>
                Create and edit deals, move them between stages through the deal
                editor, and explore your pipeline. Changes stay in this browser.
                This evaluation is not a secure team deployment: no sign-in,
                shared database, backups, or reminders are connected. Use
                fictional data only. Deal values currently support whole USD
                amounts.
              </p>
            </section>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="workspace-heading">
            <span>Workspace / Sales</span>
            <span>
              USD <ChevronDown size={12} />
            </span>
          </div>
          <Suspense fallback={<p role="status">Loading insights…</p>}>
            {page === "pipeline" ? (
              <PipelinePage
                deals={deals}
                onOpen={setEditing}
                onCreate={handleCreate}
              />
            ) : (
              <InsightsPage deals={deals} />
            )}
          </Suspense>
        </main>
        <footer className="app-footer">
          <span>CoreCRM</span>
          <span>Built around your next conversation.</span>
        </footer>
      </div>
      {editing && (
        <DealEditor
          key={editing.id}
          deal={editing}
          onSave={saveDeal}
          onClose={() => setEditing(null)}
          error={error}
        />
      )}
    </div>
  );
}
