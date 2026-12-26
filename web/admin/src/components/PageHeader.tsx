import React from "react";

export function PageHeader({
  id,
  title,
  subtitle,
  children,
}: {
  id: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="tb-page-header">
      <div>
        <h1 id={id} className="tb-page-title">
          {title}
        </h1>
        {subtitle ? <p className="tb-page-subtitle">{subtitle}</p> : null}
      </div>
      {children ? <div className="tb-page-actions">{children}</div> : null}
    </header>
  );
}
