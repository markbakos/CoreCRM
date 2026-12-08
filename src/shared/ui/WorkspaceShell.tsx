import type { ReactNode } from "react";
export type WorkspaceShellProps = {
  sidebar: ReactNode;
  children: ReactNode;
  className?: string;
};
export function WorkspaceShell({
  sidebar,
  children,
  className = "",
}: WorkspaceShellProps) {
  return (
    <div className={`app-shell ${className}`.trim()}>
      <aside className="sidebar">{sidebar}</aside>
      <div className="main-shell">{children}</div>
    </div>
  );
}
