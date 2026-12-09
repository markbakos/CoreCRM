import { useRef, useState } from "react";
import { Building2, Users, Layers2 } from "lucide-react";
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
import { RelationshipWorkspace } from "../features/relationships";
import { useHashNavigation } from "./useHashNavigation";

function SignedInWorkspace({
  session,
  onSignedOut,
}: {
  session: Session;
  onSignedOut: () => void;
}) {
  const { hash, replaceHash } = useHashNavigation();
  const [rawPage, query = ""] = hash.replace(/^#/, "").split("?");
  const resource = rawPage === "contacts" ? "contacts" : "companies";
  const params = new URLSearchParams(query);
  const workspace =
    session.workspaces.find((item) => item.id === params.get("workspace")) ??
    session.workspaces[0];
  const [reauthenticate, setReauthenticate] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const logoutPending = useRef(false);
  const main = useRef<HTMLElement>(null);
  if (!workspace)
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
    if (!workspace) return;
    replaceHash(
      `#${resource}?${new URLSearchParams({ ...next, workspace: workspace.id })}`,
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
            <a className="brand" href="#companies">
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
                    location.hash = `${resource}?workspace=${event.target.value}`;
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
                href={`#companies?workspace=${workspace.id}`}
                aria-current={resource === "companies" ? "page" : undefined}
              >
                <Building2 size={18} />
                Companies
              </a>
              <a
                href={`#contacts?workspace=${workspace.id}`}
                aria-current={resource === "contacts" ? "page" : undefined}
              >
                <Users size={18} />
                Contacts
              </a>
            </nav>
            <div className="sidebar-bottom">
              <Button
                onClick={() => void handleSignOut()}
                disabled={isSigningOut}
              >
                {isSigningOut ? "Signing out…" : "Sign out"}
              </Button>
              <div className="profile">
                <Avatar name={session.user.name} className="profile-avatar" />
                <span>
                  {session.user.name}
                  <small>{session.user.email}</small>
                </span>
              </div>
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
          <RelationshipWorkspace
            key={`${session.user.id}:${workspace.id}:${resource}`}
            workspaceId={workspace.id}
            resource={resource}
            filters={filters}
            onFiltersChange={updateFilters}
            onReauthenticate={() => setReauthenticate(true)}
          />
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
  const { state, reload, clear } = useSession();
  if (state.status === "loading")
    return (
      <main className="auth-page">
        <p role="status">Loading workspace…</p>
      </main>
    );
  if (state.status === "signedOut") return <SignInPage onSignedIn={reload} />;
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
    />
  );
}
