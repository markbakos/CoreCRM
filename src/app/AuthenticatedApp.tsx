import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { WorkspaceShell } from "../shared/ui/WorkspaceShell";
import { Button } from "../shared/ui/Button";
import { EditorDialog } from "../shared/ui/EditorDialog";
import {
  SignInForm,
  ResetPasswordForm,
  SignInPage,
  signOut,
  useSession,
  type Session,
} from "../features/auth";
import { DataPage } from "../features/data-transfer";
import { DuplicatesPage } from "../features/duplicates";
import { MyDayPage } from "../features/home";
import { GettingStarted } from "../features/onboarding";
import {
  createServerTasksApi,
  useInTabReminders,
  type RecordRef,
} from "../features/tasks";
import { ToastProvider } from "../shared/ui/Toast";
import { getLanding } from "../shared/lib/preferences";
import { WorkspaceCommands } from "./WorkspaceCommands";
import { RelationshipWorkspace } from "../features/relationships";
import { DealsWorkspace, createServerDealsApi } from "../features/deals";
import { SetupPage, useSetupStatus } from "../features/setup";
import { JoinInvitation } from "../features/team";
import { useHashNavigation } from "./useHashNavigation";
import { useInvitationToken, useResetToken } from "./useInvitationToken";
import { CalendarPage } from "../features/calendar";
import { useSignOut } from "./useSignOut";
import {
  NotificationsPage,
  useNotificationFeed,
} from "../features/notifications";
import { SuggestionsPage, useSuggestionCount } from "../features/suggestions";
import { isLocalMode } from "../shared/lib/appMode";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { parseWorkspaceRoute, type ListFilters } from "./workspaceRoute";
import { Hint, Notice, StatusMessage } from "../shared/ui/Notice";
import { AuthPage, AuthPanel } from "../shared/ui/AuthPage";
import { Actions } from "../shared/ui/Stack";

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
  const { page, section, workspaceId, filters, open } = parseWorkspaceRoute(
    hash,
    getLanding(),
  );
  const workspace =
    session.workspaces.find((item) => item.id === workspaceId) ??
    session.workspaces[0];
  const activeWorkspaceId = workspace?.id;
  const dealsApi = useMemo(
    () => (activeWorkspaceId ? createServerDealsApi(activeWorkspaceId) : null),
    [activeWorkspaceId],
  );
  const [isReauthenticating, setIsReauthenticating] = useState(false);
  const [progressRevision, setProgressRevision] = useState(0);
  const {
    isSigningOut,
    error: logoutError,
    handleSignOut,
  } = useSignOut(onSignedOut);
  const main = useRef<HTMLElement>(null);
  const feed = useNotificationFeed(
    activeWorkspaceId ?? "",
    activeWorkspaceId !== undefined && !isLocalMode,
  );
  const tasksApi = useMemo(
    () => (activeWorkspaceId ? createServerTasksApi(activeWorkspaceId) : null),
    [activeWorkspaceId],
  );
  const suggestions = useSuggestionCount(
    activeWorkspaceId ?? "",
    activeWorkspaceId !== undefined && !isLocalMode,
  );
  useInTabReminders(tasksApi, isLocalMode);
  if (!workspace || !dealsApi)
    return <p role="alert">Your account has no workspace access.</p>;
  const currentWorkspaceId = workspace.id;
  const workspaceHash = (target: string, extra = "") =>
    `#${target}?workspace=${currentWorkspaceId}${extra}`;
  function handleOpenRecord(record: RecordRef) {
    const target =
      record.type === "deal"
        ? "pipeline"
        : record.type === "company"
          ? "companies"
          : "contacts";
    location.hash = workspaceHash(target, `&open=${record.type}:${record.id}`);
  }
  // Once the record is open, the address goes back to the plain page.
  const handleOpenHandled = () => replaceHash(workspaceHash(page));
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
            unreadCount={
              feed.state.status === "ready" ? feed.state.value.unread : 0
            }
            suggestionCount={suggestions.pending}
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
          {logoutError && <Notice variant="error">{logoutError}</Notice>}
          {page === "home" ? (
            <MyDayPage
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
              currentUserId={session.user.id}
              onOpenRecord={handleOpenRecord}
            />
          ) : page === "pipeline" ? (
            <DealsWorkspace
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
              currentUserId={session.user.id}
              api={dealsApi}
              openDealId={open?.type === "deal" ? open.id : null}
              onOpenDealHandled={handleOpenHandled}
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
          ) : page === "duplicates" ? (
            <DuplicatesPage
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
            />
          ) : page === "calendar" ? (
            <CalendarPage
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
            />
          ) : page === "notifications" ? (
            !isLocalMode && (
              <NotificationsPage
                key={`${session.user.id}:${workspace.id}`}
                workspaceId={workspace.id}
                feed={feed}
              />
            )
          ) : page === "suggestions" ? (
            !isLocalMode && (
              <SuggestionsPage
                key={`${session.user.id}:${workspace.id}`}
                workspaceId={workspace.id}
                onDecided={suggestions.reload}
              />
            )
          ) : page === "data" ? (
            <DataPage
              key={`${session.user.id}:${workspace.id}`}
              workspaceId={workspace.id}
              canMoveWorkspace={workspace.role !== "member"}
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
              fallback={<StatusMessage>Loading settings…</StatusMessage>}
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
              currentUserId={session.user.id}
              canEditAnyNote={workspace.role !== "member"}
              canShareViews={workspace.role !== "member"}
              openId={
                open?.type === (page === "companies" ? "company" : "contact")
                  ? open.id
                  : null
              }
              onOpenHandled={handleOpenHandled}
              filters={filters}
              onFiltersChange={handleFiltersChange}
              onReauthenticate={() => setIsReauthenticating(true)}
            />
          )}
        </main>
      </WorkspaceShell>
      <WorkspaceCommands
        workspaceId={workspace.id}
        currentUserId={session.user.id}
        onOpenRecord={handleOpenRecord}
        onGoTo={(target) => {
          location.hash = workspaceHash(target);
        }}
      />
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
  const reset = useResetToken();
  const setup = useSetupStatus(state.status === "signedOut");
  if (reset.token) {
    const token = reset.token;
    return (
      <AuthPage>
        <AuthPanel>
          <h1>Choose a new password</h1>
          <ResetPasswordForm token={token} onFinished={reset.clear} />
        </AuthPanel>
      </AuthPage>
    );
  }
  if (invitation.token && state.status !== "loading") {
    const token = invitation.token;
    return (
      <AuthPage>
        <AuthPanel>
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
        </AuthPanel>
      </AuthPage>
    );
  }
  if (state.status === "loading")
    return (
      <AuthPage>
        <Hint role="status">Loading workspace…</Hint>
      </AuthPage>
    );
  if (state.status === "signedOut") {
    if (setup.status === "loading")
      return (
        <AuthPage>
          <Hint role="status">Loading…</Hint>
        </AuthPage>
      );
    if (setup.status === "ready" && setup.value.needsSetup)
      return <SetupPage status={setup.value} onFinished={reload} />;
    return <SignInPage onSignedIn={reload} />;
  }
  if (state.status === "error")
    return (
      <AuthPage>
        <AuthPanel>
          <h1>Cannot open workspace</h1>
          <Notice variant="error">{state.message}</Notice>
          <Actions>
            <Button variant="primary" onClick={reload}>
              Retry
            </Button>
            <Button onClick={clear}>Sign in with another account</Button>
          </Actions>
        </AuthPanel>
      </AuthPage>
    );
  return (
    <ToastProvider>
      <SignedInWorkspace
        key={state.session.user.id}
        session={state.session}
        onSignedOut={clear}
        onSessionChanged={refresh}
      />
    </ToastProvider>
  );
}
