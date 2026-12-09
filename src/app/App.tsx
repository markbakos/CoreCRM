import { WorkspaceShell } from "../shared/ui/WorkspaceShell";
import { canNavigate } from "../shared/lib/navigationGuard";
import { useWorkspace } from "../features/workspace";
import { CompaniesPage, ContactsPage } from "../features/relationships";
import { Avatar } from "../shared/ui/Avatar";
import { Button } from "../shared/ui/Button";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Users,
  Building2,
  Layers2,
  Columns3,
  ChartNoAxesCombined,
  CircleHelp,
} from "lucide-react";
import { DealEditor, PipelinePage, type Deal } from "../features/pipeline";
import { Notice } from "../shared/ui/Notice";
const pageTitles = {
  pipeline: "Pipeline",
  companies: "Companies",
  contacts: "Contacts",
  insights: "Insights",
};
function readPage(): keyof typeof pageTitles {
  const page = location.hash.slice(1);
  return page === "companies" || page === "contacts" || page === "insights"
    ? page
    : "pipeline";
}
const InsightsPage = lazy(() => import("../features/insights/InsightsPage"));
export function App() {
  const {
    deals,
    companies,
    contacts,
    error,
    clearMutationError,
    saveDeal,
    moveDeal,
    saveCompany,
    saveContact,
  } = useWorkspace();
  const [page, setPage] = useState(readPage);
  const [editing, setEditing] = useState<Deal | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    function readPosition() {
      const position: unknown = history.state?.corecrmPosition;
      return typeof position === "number" ? position : undefined;
    }
    function markPosition(position: number) {
      history.replaceState({ ...history.state, corecrmPosition: position }, "");
    }
    let currentPage = readPage();
    let currentPosition = readPosition() ?? 0;
    let lastObservedPosition = currentPosition;
    markPosition(currentPosition);

    function handleNavigation() {
      const markedPosition = readPosition();
      const position = markedPosition ?? lastObservedPosition + 1;
      if (markedPosition === undefined) markPosition(position);
      // A fragment traversal can emit both popstate and hashchange.
      if (position === lastObservedPosition) return;
      lastObservedPosition = position;
      const next = readPage();
      if (next !== currentPage && !canNavigate()) {
        history.go(currentPosition - position);
        return;
      }
      currentPosition = position;
      if (next === currentPage) return;
      currentPage = next;
      clearMutationError();
      setEditing(null);
      setPage(next);
    }
    window.addEventListener("popstate", handleNavigation);
    window.addEventListener("hashchange", handleNavigation);
    return () => {
      window.removeEventListener("popstate", handleNavigation);
      window.removeEventListener("hashchange", handleNavigation);
    };
  }, []);
  function handleCreate(stage: Deal["stage"] = "New") {
    clearMutationError();
    setEditing({
      id: crypto.randomUUID(),
      title: "",
      companyId: null,
      contactId: null,
      company: "",
      contact: "",
      amount: 0,
      stage,
      owner: "Alex Morgan",
      nextAction: "",
      notes: "",
    });
  }
  function handleOpenDeal(deal: Deal) {
    clearMutationError();
    setEditing(deal);
  }
  function handleCloseDeal() {
    clearMutationError();
    setEditing(null);
  }
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <WorkspaceShell
        sidebar={
          <>
            <a className="brand" href="#pipeline">
              <span className="brand-symbol">
                <Layers2 size={22} />
              </span>
              CoreCRM
            </a>
            <div className="workspace-label">
              <span className="workspace-icon">S</span>
              <span>
                Studio workspace<small>Local demo</small>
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
                href="#contacts"
                aria-current={page === "contacts" ? "page" : undefined}
              >
                <Users size={18} /> Contacts
              </a>
              <a
                href="#companies"
                aria-current={page === "companies" ? "page" : undefined}
              >
                <Building2 size={18} /> Companies
              </a>
              <a
                href="#insights"
                aria-current={page === "insights" ? "page" : undefined}
              >
                <ChartNoAxesCombined size={18} /> Insights
              </a>
            </nav>
            <div className="sidebar-bottom">
              <Button
                className="help-button"
                onClick={() => setShowHelp(!showHelp)}
                aria-expanded={showHelp}
              >
                <CircleHelp size={16} /> Demo workspace
              </Button>
              <div className="profile">
                <Avatar name="Alex Morgan" className="profile-avatar" />
                <span>
                  Alex Morgan<small>Demo user · Browser storage</small>
                </span>
              </div>
            </div>
          </>
        }
      >
        <main id="main" className="workspace-main" ref={main} tabIndex={-1}>
          {showHelp && (
            <section className="help-panel">
              <h2>Local demo workspace</h2>
              <p>
                Create and edit deals, drag cards between stages or use their
                Move controls, and explore your pipeline. Changes stay in this
                browser. This evaluation is not a secure team deployment: no
                sign-in, shared database, backups, or reminders are connected.
                Use fictional data only. Deal values currently support whole USD
                amounts.
              </p>
            </section>
          )}
          {error && (
            <Notice variant="error" isPageLevel>
              {error}
            </Notice>
          )}
          <Suspense fallback={<p role="status">Loading insights…</p>}>
            {page === "pipeline" ? (
              <PipelinePage
                deals={deals}
                onOpen={handleOpenDeal}
                onCreate={handleCreate}
                onMove={moveDeal}
              />
            ) : page === "companies" || page === "contacts" ? (
              page === "companies" ? (
                <CompaniesPage
                  companies={companies}
                  contacts={contacts}
                  deals={deals}
                  error={error}
                  onClearMutationError={clearMutationError}
                  onSaveCompany={saveCompany}
                  onOpenDeal={(id) => {
                    const deal = deals.find((item) => item.id === id);
                    if (deal) handleOpenDeal(deal);
                  }}
                />
              ) : (
                <ContactsPage
                  companies={companies}
                  contacts={contacts}
                  deals={deals}
                  error={error}
                  onClearMutationError={clearMutationError}
                  onSaveContact={saveContact}
                  onOpenDeal={(id) => {
                    const deal = deals.find((item) => item.id === id);
                    if (deal) handleOpenDeal(deal);
                  }}
                />
              )
            ) : (
              <InsightsPage deals={deals} />
            )}
          </Suspense>
        </main>
      </WorkspaceShell>
      {editing && (
        <DealEditor
          key={editing.id}
          deal={editing}
          companies={companies}
          contacts={contacts}
          onSave={saveDeal}
          onClose={handleCloseDeal}
          error={error}
        />
      )}
    </>
  );
}
