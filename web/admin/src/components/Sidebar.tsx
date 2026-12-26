import React, { useLayoutEffect, useRef } from "react";
import { Icon, type IconName } from "./Icon";

export type SidebarTheme = "admin" | "center" | "light";

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  group?: "readonly";
  /** Đường dẫn khác cũng làm mục này sáng lên. */
  also?: string[];
}

export interface SidebarProps {
  theme: SidebarTheme;
  roleTitle: string;
  scopeLabel: string;
  userName: string;
  items: NavItem[];
  currentPath: string;
  onNavigate: (path: string) => void;
  onLogout: () => void;
}

export function Sidebar({
  theme,
  roleTitle,
  scopeLabel,
  userName,
  items,
  currentPath,
  onNavigate,
  onLogout,
}: SidebarProps) {
  const mainItems = items.filter((i) => i.group !== "readonly");
  const readonlyItems = items.filter((i) => i.group === "readonly");

  // Miếng kính trượt tới mục đang mở.
  const nav = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = nav.current?.querySelector<HTMLElement>(".tb-nav-item--active");
      const mark = pill.current;
      if (!mark) return;
      mark.style.opacity = el ? "1" : "0";
      if (!el) return;
      mark.style.height = `${el.offsetHeight}px`;
      mark.style.transform = `translateY(${el.offsetTop}px)`;
    };
    place();
    // Phông tải xong hay menu đổi bề rộng thì mục đổi chiều cao, đặt lại vị trí.
    const watch = new ResizeObserver(place);
    if (nav.current) watch.observe(nav.current);
    return () => watch.disconnect();
  }, [currentPath, items]);

  const renderItem = (item: NavItem) => {
    const active = [item.path, ...(item.also ?? [])].some(
      (p) => currentPath === p || currentPath.startsWith(`${p}/`),
    );
    return (
      <button
        key={item.path}
        type="button"
        className={`tb-nav-item ${active ? "tb-nav-item--active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => onNavigate(item.path)}
      >
        <Icon name={item.icon} size={17} />
        <span>{item.label}</span>
      </button>
    );
  };

  return (
    <aside className={`tb-sidebar tb-sidebar--${theme}`} aria-label="Menu chính">
      <div className="tb-sidebar-brand">
        <span className="tb-sidebar-logo">
          <img src="/assets/logo-nho.svg" alt="" />
        </span>
        <span className="tb-sidebar-brand-name">TicketBus</span>
      </div>

      <div className="tb-role-card">
        <div className="tb-role-card-title">{roleTitle}</div>
        <div className="tb-role-card-scope" title={scopeLabel}>
          {scopeLabel}
        </div>
      </div>

      <nav className="tb-nav" aria-label="Điều hướng" ref={nav}>
        <span className="tb-nav-pill" aria-hidden="true" ref={pill} />
        {mainItems.map(renderItem)}
        {readonlyItems.length > 0 ? (
          <>
            <div className="tb-nav-group-label">Chỉ xem</div>
            {readonlyItems.map(renderItem)}
          </>
        ) : null}
      </nav>

      <div className="tb-sidebar-footer">
        <div className="tb-sidebar-user">{userName}</div>
        <button type="button" className="tb-sidebar-logout" onClick={onLogout}>
          Đăng xuất
        </button>
      </div>
    </aside>
  );
}
