import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type NavItem } from "./index";

export function CommandPalette({
  open,
  items,
  onSelect,
  onClose,
}: {
  open: boolean;
  items: NavItem[];
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        (i.section?.toLowerCase().includes(q) ?? false),
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="tb-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Tìm nhanh trang"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tb-cmd-box">
        <input
          ref={inputRef}
          className="tb-cmd-input"
          placeholder="Tìm trang cần mở..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor((c) => Math.min(Math.max(0, filtered.length - 1), c + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, c - 1));
            } else if (e.key === "Enter" && filtered[cursor]) {
              e.preventDefault();
              onSelect(filtered[cursor].path);
              onClose();
            }
          }}
        />
        <div className="tb-cmd-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="tb-cmd-empty">Không tìm thấy trang phù hợp.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.path}
                type="button"
                role="option"
                aria-selected={idx === cursor}
                className={`tb-cmd-item${idx === cursor ? " tb-cmd-item--active" : ""}`}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => {
                  onSelect(item.path);
                  onClose();
                }}
              >
                <Icon name={item.icon} size={16} />
                <span className="tb-cmd-label">{item.label}</span>
                {item.section ? <span className="tb-cmd-sec">{item.section}</span> : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
