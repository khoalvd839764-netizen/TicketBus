import React from "react";
import { Icon, type IconName } from "./Icon";

export interface PanelSection {
  title?: string;
  items: Array<string | { icon: IconName; text: string }>;
  kind?: "allow" | "deny";
}

/** Tấm kính tối viền đồng bên phải các form. */
export function RolePermissionPanel({
  heading,
  sections,
  children,
}: {
  heading: string;
  sections: PanelSection[];
  children?: React.ReactNode;
}) {
  return (
    <aside className="tb-glass tb-panel" aria-label={heading}>
      <h2>{heading}</h2>
      {sections.map((sec, i) => (
        <div key={sec.title ?? i}>
          {sec.title ? <h3>{sec.title}</h3> : null}
          <ul>
            {sec.items.map((item) => {
              const text = typeof item === "string" ? item : item.text;
              return (
                <li key={text}>
                  {typeof item !== "string" ? (
                    <span className="tb-panel-icon">
                      <Icon name={item.icon} size={16} />
                    </span>
                  ) : sec.kind ? (
                    <Icon name={sec.kind === "allow" ? "check" : "x"} size={15} />
                  ) : null}
                  <span>{text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {children}
    </aside>
  );
}
