import { Suspense, lazy, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Building2,
  Columns3,
  Layers2,
  Settings as SettingsIcon,
  Users,
} from "lucide-react";
import { WorkspaceShell } from "../shared/ui/WorkspaceShell";
import { Avatar } from "../shared/ui/Avatar";
import { Button } from "../shared/ui/Button";
import { EditorDialog } from "../shared/ui/EditorDialog";
import { canNavigate } from "../shared/lib/navigationGuard";
import {
  SignInForm,
  SignInPage,
  signOut,
  useSession,
  type Session,
} from "../features/auth";
import { DataPage } from "../features/data-transfer";
import { isLocalMode } from "../shared/lib/appMode";
import { GettingStarted } from "../features/onboarding";
import { RelationshipWorkspace } from "../features/relationships";
import { DealsWorkspace, createServerDealsApi } from "../features/deals";
import type { SettingsSection } from "../features/settings";
import { SetupPage, useSetupStatus } from "../features/setup";
import { JoinInvitation } from "../features/team";
import { useHashNavigation } from "./useHashNavigation";
import { useInvitationToken } from "./useInvitationToken";

// Settings is only needed by people managing the workspace, so it loads on demand.
// Written inline so ordinary builds leave the browser-database code out entirely.
const BrowserDataPanel =
  import.meta.env.MODE === "browser"
    ? lazy(() => import("../local/BrowserDataPanel"))
    : null;
const SettingsPage = lazy(() =>
  import("../features/settings").then((module) => ({
    default: module.SettingsPage,
  })),
);

function SignedInWorkspace({
  session,
  onSignedOut,
  onSessionChanged,
}: {
  session: Session;
  onSignedOut: () => void;
  onSessionChanged: () => void;
}) {
  const { hash, replaceHash } = useHashNavigation();
  const [rawPage, query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const page =
    rawPage === "contacts" ||
    rawPage === "companies" ||
    rawPage === "settings" ||
    rawPage === "data"
      ? rawPage
      : "pipeline";
  const section: SettingsSection =
    params.get("section") === "team" && !isLocalMode
      ? "team"
      : params.get("section") === "pipelines"
        ? "pipelines"
        : "general";
  const workspace =
    session.workspaces.find((item) => item.id === params.get("workspace")) ??
    session.workspaces[0];
  const workspaceId = workspace?.id;
  const dealsApi = useMemo(
    () => (workspaceId ? createServerDealsApi(workspaceId) : null),
    [workspaceId],
  );
  const [reauthenticate, setReauthenticate] = useState(false);
  const [progressRevision, setProgressRevision] = useState(0);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const logoutPending = useRef(false);
  const main = useRef<HTMLElement>(null);
  if (!workspace || !dealsApi)
    return <p role="alert">Your account has no workspace access.</p>;
  const filters = {
    q: (params.get("q") ?? "").slice(0, 100),
    sort: params.get("sort") === "desc" ? ("desc" as const) : ("asc" as const),
    archived:
      params.get("archived") === "include"
        ? ("include" as const)
        : ("exclude" as const),
  };
  function updateFilters(next: typeof filters) {
    if (
      !workspace ||
      page === "pipeline" ||
      page === "settings" ||
      page === "data"
    )
      return;
    replaceHash(
      `#${page}?${new URLSearchParams({ ...next, workspace: workspace.id })}`,
    );
  }
  async function handleSignOut() {
    if (logoutPending.current || !canNavigate()) return;
    logoutPending.current = true;
    setIsSigningOut(true);
    setLogoutError(null);
    try {
      await signOut();
      onSignedOut();
    } catch (error) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Could not sign out. Try again.",
      );
    } finally {
      logoutPending.current = false;
      setIsSigningOut(false);
    }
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
            <a className="brand" href={`#pipeline?workspace=${workspace.id}`}>
              <span className="brand-symbol">
                <Layers2 size={22} />
              </span>
              CoreCRM
            </a>
            <div className="workspace-label">
              <span className="workspace-icon">
                {workspace.name.slice(0, 1).toUpperCase()}
              </span>
              <span>
                {workspace.name}
                <small>{workspace.role}</small>
              </span>
            </div>
            {session.workspaces.length > 1 && (
              <label>
                Workspace
                <select
                  aria-label="Workspace"
                  value={workspace.id}
                  onChange={(event) => {
                    location.hash = `${page}?workspace=${event.target.value}`;
                  }}
                >
                  {session.workspaces.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className="nav-label">WORKSPACE</p>
            <nav aria-label="Main navigation">
              <a
                href={`#pipeline?workspace=${workspace.id}`}
                aria-current={page === "pipeline" ? "page" : undefined}
              >
                <Columns3 size={18} />
                Pipeline
              </a>
              <a
                href={`#companies?workspace=${workspace.id}`}
                aria-current={page === "companies" ? "page" : undefined}
              >
                <Building2 size={18} />
                Companies
              </a>
              <a
                href={`#contacts?workspace=${workspace.id}`}
                aria-current={page === "contacts" ? "page" : undefined}
              >
                <Users size={18} />
                Contacts
              </a>
            </nav>
            <div className="sidebar-bottom">
              <a
                className="sidebar-link"
                href={`#data?workspace=${workspace.id}`}
                aria-current={page === "data" ? "page" : undefined}
              >
                <ArrowUpDown size={18} />
                Import and export
              </a>
              <a
                className="sidebar-link"
                href={`#settings?workspace=${workspace.id}`}
                aria-current={page === "settings" ? "page" : undefined}
              >
                <SettingsIcon size={18} />
                Settings
              </a>
              {isLocalMode ? (
                <p className="local-note">
                  <strong>Saved in this browser only.</strong> Back it up from{" "}
                  <a href={`#data?workspace=${workspace.id}`}>
                    Import and export
                  </a>
                  .
                </p>
              ) : (
                <>
                  <Button
                    onClick={() => void handleSignOut()}
                    disabled={isSigningOut}
                  >
                    {isSigningOut ? "Signing out…" : "Sign out"}
                  </Button>
                  <div className="profile">
                    <Avatar
                      name={session.user.name}
                      className="profile-avatar"
                    />
                    <span>
                      {session.user.name}
                      <small>{session.user.email}</small>
                    </span>
                  </div>
                </>
              )}
            </div>
          </>
        }
      >
        <main
          ref={main}
          id="main"
          tabIndex={-1}
          className="workspace-main"
          inert={isSigningOut}
        >
          {logoutError && (
            <p role="alert" className="error">
              {logoutError}
            </p>
          )}
          {page === "pipeline" ? (
            <DealsWorkspace
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
              currentUserId={session.user.id}
              api={dealsApi}
              onReauthenticate={() => setReauthenticate(true)}
              onDealSaved={() => setProgressRevision((value) => value + 1)}
              banner={
                <GettingStarted
                  workspaceId={workspace.id}
                  userId={session.user.id}
                  workspaceName={workspace.name}
                  role={workspace.role}
                  revision={progressRevision}
                />
              }
            />
          ) : page === "data" ? (
            <DataPage
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
              onImported={() => setProgressRevision((value) => value + 1)}
              storagePanel={
                BrowserDataPanel && (
                  <Suspense fallback={null}>
                    <BrowserDataPanel />
                  </Suspense>
                )
              }
            />
          ) : page === "settings" ? (
            <Suspense
              fallback={
                <p role="status" className="list-message">
                  Loading settings…
                </p>
              }
            >
              <SettingsPage
                key={`${session.user.id}:${workspace.id}`}
                workspaceId={workspace.id}
                currentUserId={session.user.id}
                api={dealsApi}
                section={section}
                sectionHref={(next) =>
                  `#settings?section=${next}&workspace=${workspace.id}`
                }
                onSessionChanged={onSessionChanged}
              />
            </Suspense>
          ) : (
            <RelationshipWorkspace
              key={`${session.user.id}:${workspace.id}:${page}`}
              workspaceId={workspace.id}
              resource={page}
              filters={filters}
              onFiltersChange={updateFilters}
              onReauthenticate={() => setReauthenticate(true)}
            />
          )}
        </main>
      </WorkspaceShell>
      {reauthenticate && (
        <EditorDialog
          title="Sign in again"
          isDirty={false}
          onClose={() => setReauthenticate(false)}
        >
          <SignInForm
            email={session.user.email}
            onSignedIn={() => setReauthenticate(false)}
          />
        </EditorDialog>
      )}
    </>
  );
}
export function AuthenticatedApp() {
  const { state, reload, clear, refresh } = useSession();
  const invitation = useInvitationToken();
  const setup = useSetupStatus(state.status === "signedOut");
  if (invitation.token && state.status !== "loading") {
    const token = invitation.token;
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <JoinInvitation
            token={token}
            user={state.status === "ready" ? state.session.user : null}
            onSignOut={() => {
              void signOut().then(clear, clear);
            }}
            onFinished={() => {
              invitation.clear();
              reload();
            }}
          />
        </section>
      </main>
    );
  }
  if (state.status === "loading")
    return (
      <main className="auth-page">
        <p role="status">Loading workspace…</p>
      </main>
    );
  if (state.status === "signedOut") {
    if (setup.status === "loading")
      return (
        <main className="auth-page">
          <p role="status">Loading…</p>
        </main>
      );
    if (setup.status === "ready" && setup.value.needsSetup)
      return <SetupPage status={setup.value} onFinished={reload} />;
    return <SignInPage onSignedIn={reload} />;
  }
  if (state.status === "error")
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <h1>Cannot open workspace</h1>
          <p role="alert">{state.message}</p>
          <Button onClick={reload}>Retry</Button>
          <Button onClick={clear}>Sign in with another account</Button>
        </section>
      </main>
    );
  return (
    <SignedInWorkspace
      key={state.session.user.id}
      session={state.session}
      onSignedOut={clear}
      onSessionChanged={refresh}
    />
  );
}
