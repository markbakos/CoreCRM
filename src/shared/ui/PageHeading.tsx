import type { ReactNode } from "react";
export type PageHeadingProps = {
  title: string;
  description?: string;
  icon?: ReactNode;
  count?: ReactNode;
  children?: ReactNode;
};
export function PageHeading({
  title,
  description,
  icon,
  count,
  children,
}: PageHeadingProps) {
  return (
    <header className="page-heading">
      <div className="page-heading-title">
        {icon}
        <h1>{title}</h1>
        {count !== undefined && <span className="resource-count">{count}</span>}
        {description && <p>{description}</p>}
      </div>
      <div className="page-heading-actions">{children}</div>
    </header>
  );
}
