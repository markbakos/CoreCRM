import type { ReactNode } from "react";
import {
  ArrowUpDown,
  Bell,
  CalendarDays,
  CalendarCheck,
  Building2,
  Columns3,
  GitMerge,
  Layers2,
  LogOut,
  Settings as SettingsIcon,
  Users,
  Inbox,
} from "lucide-react";
import type { Session } from "../features/auth";
import { Avatar } from "../shared/ui/Avatar";
import { Chip } from "../shared/ui/Chip";
import { ActionMenu } from "../shared/ui/ActionMenu";
import { VisuallyHidden } from "../shared/ui/VisuallyHidden";
import { isLocalMode } from "../shared/lib/appMode";
import type { WorkspacePage } from "./workspaceRoute";

type SessionWorkspace = Session["workspaces"][number];

function NavLink({
  page,
  current,
  workspaceId,
  icon,
  trailing,
  children,
}: {
  page: WorkspacePage;
  current: WorkspacePage;
  workspaceId: string;
  icon: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <a
      href={`#${page}?workspace=${workspaceId}`}
      aria-current={page === current ? "page" : undefined}
    >
      {icon}
      {children}
      {trailing}
    </a>
  );
}

interface WorkspaceSidebarProps {
  session: Session;
  workspace: SessionWorkspace;
  page: WorkspacePage;
  isSigningOut: boolean;
  /** Notifications not read yet; shown next to the link. */
  unreadCount: number;
  /** Suggestions from keys that need approval, waiting for a decision. */
  suggestionCount: number;
  onSignOut: () => void;
}

export function WorkspaceSidebar({
  session,
  workspace,
  page,
  isSigningOut,
  unreadCount,
  suggestionCount,
  onSignOut,
}: WorkspaceSidebarProps) {
  const link = { current: page, workspaceId: workspace.id };
  return (
    <>
      <a className="brand" href={`#home?workspace=${workspace.id}`}>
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
        <NavLink page="home" icon={<CalendarCheck size={18} />} {...link}>
          My day
        </NavLink>
        <NavLink page="calendar" icon={<CalendarDays size={18} />} {...link}>
          Calendar
        </NavLink>
        <NavLink page="pipeline" icon={<Columns3 size={18} />} {...link}>
          Pipeline
        </NavLink>
        <NavLink page="companies" icon={<Building2 size={18} />} {...link}>
          Companies
        </NavLink>
        <NavLink page="contacts" icon={<Users size={18} />} {...link}>
          Contacts
        </NavLink>
        <NavLink page="duplicates" icon={<GitMerge size={18} />} {...link}>
          Duplicates
        </NavLink>
        {!isLocalMode && (
          <NavLink
            page="notifications"
            icon={<Bell size={18} />}
            trailing={
              unreadCount > 0 && (
                <Chip variant="info">
                  {unreadCount > 99 ? "99+" : unreadCount}
                  <VisuallyHidden> unread</VisuallyHidden>
                </Chip>
              )
            }
            {...link}
          >
            Notifications
          </NavLink>
        )}
        {!isLocalMode && (suggestionCount > 0 || page === "suggestions") && (
          <NavLink
            page="suggestions"
            icon={<Inbox size={18} />}
            trailing={
              <Chip variant="info">
                {suggestionCount > 99 ? "99+" : suggestionCount}
                <VisuallyHidden> waiting</VisuallyHidden>
              </Chip>
            }
            {...link}
          >
            Suggestions
          </NavLink>
        )}
      </nav>
      <div className="sidebar-bottom">
        {isLocalMode && (
          <p className="local-note">
            <strong>Saved in this browser only.</strong> Back it up from{" "}
            <a href={`#data?workspace=${workspace.id}`}>Import and export</a>.
          </p>
        )}
        <ActionMenu
          label="Account menu"
          trigger={
            <>
              <Avatar name={session.user.name} className="profile-avatar" />
              <span className="profile-name">
                {session.user.name}
                <small>
                  {isLocalMode ? "This browser" : session.user.email}
                </small>
              </span>
            </>
          }
          items={[
            {
              id: "data",
              label: "Import and export",
              icon: <ArrowUpDown size={16} aria-hidden="true" />,
              href: `#data?workspace=${workspace.id}`,
            },
            {
              id: "settings",
              label: "Settings",
              icon: <SettingsIcon size={16} aria-hidden="true" />,
              href: `#settings?workspace=${workspace.id}`,
            },
            ...(isLocalMode
              ? []
              : [
                  {
                    id: "sign-out",
                    label: isSigningOut ? "Signing out…" : "Sign out",
                    icon: <LogOut size={16} aria-hidden="true" />,
                    onSelect: onSignOut,
                    isDisabled: isSigningOut,
                  },
                ]),
          ]}
        />
      </div>
    </>
  );
}
