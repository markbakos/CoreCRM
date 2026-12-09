import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { WorkspaceShell } from "../shared/ui/WorkspaceShell";
import { Button } from "../shared/ui/Button";
import { EditorDialog } from "../shared/ui/EditorDialog";
import {
  SignInForm,
  SignInPage,
  signOut,
  useSession,
  type Session,
} from "../features/auth";
import { DataPage } from "../features/data-transfer";
import { GettingStarted } from "../features/onboarding";
import { RelationshipWorkspace } from "../features/relationships";
import { DealsWorkspace, createServerDealsApi } from "../features/deals";
import { SetupPage, useSetupStatus } from "../features/setup";
import { JoinInvitation } from "../features/team";
import { useHashNavigation } from "./useHashNavigation";
import { useInvitationToken } from "./useInvitationToken";
import { useSignOut } from "./useSignOut";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { parseWorkspaceRoute, type ListFilters } from "./workspaceRoute";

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
  const { page, section, workspaceId, filters } = parseWorkspaceRoute(hash);
  const workspace =
    session.workspaces.find((item) => item.id === workspaceId) ??
    session.workspaces[0];
  const dealsApi = useMemo(
    () => (workspace ? createServerDealsApi(workspace.id) : null),
    [workspace],
  );
  const [isReauthenticating, setIsReauthenticating] = useState(false);
  const [progressRevision, setProgressRevision] = useState(0);
  const {
    isSigningOut,
    error: logoutError,
    handleSignOut,
  } = useSignOut(onSignedOut);
  const main = useRef<HTMLElement>(null);
  if (!workspace || !dealsApi)
    return <p role="alert">Your account has no workspace access.</p>;
  const currentWorkspaceId = workspace.id;
  function handleFiltersChange(next: ListFilters) {
    if (page !== "companies" && page !== "contacts") return;
    replaceHash(
      `#${page}?${new URLSearchParams({ ...next, workspace: currentWorkspaceId })}`,
    );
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
          <WorkspaceSidebar
            session={session}
            workspace={workspace}
            page={page}
            isSigningOut={isSigningOut}
            onSignOut={() => void handleSignOut()}
          />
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
              onReauthenticate={() => setIsReauthenticating(true)}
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
              onFiltersChange={handleFiltersChange}
              onReauthenticate={() => setIsReauthenticating(true)}
            />
          )}
        </main>
      </WorkspaceShell>
      {isReauthenticating && (
        <EditorDialog
          title="Sign in again"
          isDirty={false}
          onClose={() => setIsReauthenticating(false)}
        >
          <SignInForm
            email={session.user.email}
            onSignedIn={() => setIsReauthenticating(false)}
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
