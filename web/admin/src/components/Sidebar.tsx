import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LogoMark } from "./AnimatedLogo";
import { Icon, type IconName } from "./Icon";

export type SidebarTheme = "admin" | "center" | "care" | "light" | "it";

/** Icon trên thẻ vai trò, đi cùng màu nhấn. */
export const ROLE_ICON: Record<SidebarTheme, IconName> = { admin: "shield", center: "cal", care: "users", light: "chart", it: "phone" };

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Nhóm gom thành 1 mục trên sidebar; các trang con hiện thành tab ngang trong trang. */
  section?: string;
  /** Tiêu đề phân nhóm trên sidebar (vd "Khai thác", "Vé và khách hàng" khi giữ cả hai phạm vi). */
  groupLabel?: string;
  group?: "readonly";
  /** Đường dẫn khác cũng làm mục này sáng lên. */
  also?: string[];
  badge?: number;
  badgeLabel?: string;
  badgeTone?: "danger" | "warn";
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
  onOpenSecurity?: () => void;
  onOpenSearch?: () => void;
}

interface SidebarEntry {
  key: string;
  label: string;
  icon: IconName;
  targetPath: string;
  groupLabel?: string;
  members: NavItem[];
  badge?: number;
  badgeLabel?: string;
  badgeTone?: "danger" | "warn";
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "TB";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function matchesPath(item: NavItem, currentPath: string): boolean {
  return [item.path, ...(item.also ?? [])].some(
    (p) => currentPath === p || currentPath.startsWith(`${p}/`),
  );
}

/** Gom các mục có cùng `section` thành 1 dòng duy nhất trên thanh menu. */
function buildEntries(items: NavItem[]): SidebarEntry[] {
  const out: SidebarEntry[] = [];
  const bySection = new Map<string, SidebarEntry>();
  for (const item of items) {
    if (!item.section) {
      out.push({
        key: item.path,
        label: item.label,
        icon: item.icon,
        targetPath: item.path,
        groupLabel: item.groupLabel,
        members: [item],
        badge: item.badge,
        badgeLabel: item.badgeLabel,
        badgeTone: item.badgeTone,
      });
      continue;
    }
    const secKey = `${item.groupLabel ?? ""}::${item.section}`;
    const existing = bySection.get(secKey);
    if (existing) {
      existing.members.push(item);
      if (item.badge && item.badge > 0) {
        existing.badge = (existing.badge ?? 0) + item.badge;
        if (item.badgeTone === "danger") existing.badgeTone = "danger";
        else if (!existing.badgeTone) existing.badgeTone = item.badgeTone;
        if (item.badgeLabel) existing.badgeLabel = item.badgeLabel;
      }
    } else {
      const entry: SidebarEntry = {
        key: `sec:${secKey}`,
        label: item.section,
        icon: item.icon,
        targetPath: item.path,
        groupLabel: item.groupLabel,
        members: [item],
        badge: item.badge,
        badgeLabel: item.badgeLabel,
        badgeTone: item.badgeTone,
      };
      bySection.set(secKey, entry);
      out.push(entry);
    }
  }
  return out;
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
  onOpenSecurity,
  onOpenSearch,
}: SidebarProps) {
  const mainEntries = buildEntries(items.filter((i) => i.group !== "readonly"));
  const readonlyEntries = buildEntries(items.filter((i) => i.group === "readonly"));
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [currentPath]);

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
    const watch = new ResizeObserver(place);
    if (nav.current) watch.observe(nav.current);
    return () => watch.disconnect();
  }, [currentPath, items]);

  const renderEntry = (entry: SidebarEntry) => {
    const active = entry.members.some((m) => matchesPath(m, currentPath));
    return (
      <button
        key={entry.key}
        type="button"
        className={`tb-nav-item ${active ? "tb-nav-item--active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => {
          setMenuOpen(false);
          onNavigate(entry.targetPath);
        }}
      >
        <Icon name={entry.icon} size={17} />
        <span className="tb-nav-label">{entry.label}</span>
        {entry.badge && entry.badge > 0 ? (
          <>
            <span
              className={`tb-nav-badge${entry.badgeTone === "danger" ? " tb-nav-badge--danger" : ""}`}
              aria-hidden="true"
            >
              {entry.badge > 99 ? "99+" : entry.badge}
            </span>
            <span className="tb-sr-only">
              {entry.badgeLabel ?? `${entry.badge} mục cần xử lý`}
            </span>
          </>
        ) : null}
      </button>
    );
  };

  return (
    <aside className={`tb-sidebar tb-sidebar--${theme}`} aria-label="Menu chính">
      <div className="tb-sidebar-head">
        <div className="tb-sidebar-brand">
          <span className="tb-sidebar-logo">
            <LogoMark />
          </span>
          <span className="tb-sidebar-brand-name">TicketBus</span>
        </div>
        <button
          type="button"
          className="tb-sidebar-toggle"
          aria-expanded={menuOpen}
          aria-controls="tb-sidebar-menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Icon name={menuOpen ? "x" : "menu"} size={18} />
          <span>{menuOpen ? "Đóng" : "Menu"}</span>
        </button>
      </div>

      <div
        id="tb-sidebar-menu"
        className={`tb-sidebar-body${menuOpen ? " tb-sidebar-body--open" : ""}`}
      >
        <div className="tb-role-card">
          <Icon name={ROLE_ICON[theme]} size={22} />
          <div>
            <div className="tb-role-card-title">{roleTitle}</div>
            <div className="tb-role-card-scope" title={scopeLabel}>
              {scopeLabel}
            </div>
          </div>
        </div>

        {onOpenSearch ? (
          <button
            type="button"
            className="tb-sidebar-search"
            onClick={() => {
              setMenuOpen(false);
              onOpenSearch();
            }}
            aria-label="Tìm nhanh trang (Ctrl+K)"
          >
            <span>Tìm nhanh</span>
            <kbd>Ctrl K</kbd>
          </button>
        ) : null}

        <nav className="tb-nav" aria-label="Điều hướng" ref={nav}>
          <span className="tb-nav-pill" aria-hidden="true" ref={pill} />
          {mainEntries.map((entry, idx) => {
            const prevGroup = idx > 0 ? mainEntries[idx - 1].groupLabel : undefined;
            const showGroup = Boolean(entry.groupLabel && entry.groupLabel !== prevGroup);
            return (
              <React.Fragment key={entry.key}>
                {showGroup ? <div className="tb-nav-group-label">{entry.groupLabel}</div> : null}
                {renderEntry(entry)}
              </React.Fragment>
            );
          })}
          {readonlyEntries.length > 0 ? (
            <>
              <div className="tb-nav-group-label">Chỉ xem</div>
              {readonlyEntries.map(renderEntry)}
            </>
          ) : null}
        </nav>

        <div className="tb-sidebar-footer">
          <div className="tb-account-card">
            <span className="tb-account-avatar" aria-hidden="true">
              {initialsOf(userName)}
            </span>
            <div className="tb-account-info">
              <div className="tb-account-name" title={userName}>
                {userName}
              </div>
              <div className="tb-account-role">{roleTitle}</div>
            </div>
            {onOpenSecurity ? (
              <button
                type="button"
                className="tb-account-logout tb-account-action"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSecurity();
                }}
                aria-label="Trình duyệt đã nhớ"
                title="Trình duyệt đã nhớ"
              >
                <Icon name="shield" size={17} />
              </button>
            ) : null}
            <button
              type="button"
              className="tb-account-logout"
              onClick={() => {
                setMenuOpen(false);
                onLogout();
              }}
              aria-label="Đăng xuất"
              title="Đăng xuất"
            >
              <Icon name="logout" size={17} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
