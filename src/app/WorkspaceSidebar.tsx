import type { ReactNode } from "react";
import {
  ArrowUpDown,
  Building2,
  Columns3,
  Layers2,
  Settings as SettingsIcon,
  Users,
} from "lucide-react";
import type { Session } from "../features/auth";
import { Avatar } from "../shared/ui/Avatar";
import { Button } from "../shared/ui/Button";
import { isLocalMode } from "../shared/lib/appMode";
import type { WorkspacePage } from "./workspaceRoute";

type SessionWorkspace = Session["workspaces"][number];

function NavLink({
  page,
  current,
  workspaceId,
  icon,
  className,
  children,
}: {
  page: WorkspacePage;
  current: WorkspacePage;
  workspaceId: string;
  icon: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={`#${page}?workspace=${workspaceId}`}
      aria-current={page === current ? "page" : undefined}
    >
      {icon}
      {children}
    </a>
  );
}

interface WorkspaceSidebarProps {
  session: Session;
  workspace: SessionWorkspace;
  page: WorkspacePage;
  isSigningOut: boolean;
  onSignOut: () => void;
}

export function WorkspaceSidebar({
  session,
  workspace,
  page,
  isSigningOut,
  onSignOut,
}: WorkspaceSidebarProps) {
  const link = { current: page, workspaceId: workspace.id };
  return (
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
        <NavLink page="pipeline" icon={<Columns3 size={18} />} {...link}>
          Pipeline
        </NavLink>
        <NavLink page="companies" icon={<Building2 size={18} />} {...link}>
          Companies
        </NavLink>
        <NavLink page="contacts" icon={<Users size={18} />} {...link}>
          Contacts
        </NavLink>
      </nav>
      <div className="sidebar-bottom">
        <NavLink
          page="data"
          icon={<ArrowUpDown size={18} />}
          className="sidebar-link"
          {...link}
        >
          Import and export
        </NavLink>
        <NavLink
          page="settings"
          icon={<SettingsIcon size={18} />}
          className="sidebar-link"
          {...link}
        >
          Settings
        </NavLink>
        {isLocalMode ? (
          <p className="local-note">
            <strong>Saved in this browser only.</strong> Back it up from{" "}
            <a href={`#data?workspace=${workspace.id}`}>Import and export</a>.
          </p>
        ) : (
          <>
            <Button onClick={onSignOut} disabled={isSigningOut}>
              {isSigningOut ? "Signing out…" : "Sign out"}
            </Button>
            <div className="profile">
              <Avatar name={session.user.name} className="profile-avatar" />
              <span>
                {session.user.name}
                <small>{session.user.email}</small>
              </span>
            </div>
          </>
        )}
      </div>
    </>
  );
}
