import React from "react";
import { Button } from "./Button";

export function paginate<T>(items: T[], page: number, pageSize: number) {
  const size = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * size;
  const pageItems = items.slice(start, start + size);
  const from = items.length === 0 ? 0 : start + 1;
  const to = start + pageItems.length;
  return { pageItems, totalPages, currentPage, from, to };
}

export function Pagination({
  page,
  totalItems,
  pageSize,
  onPageChange,
  label = "Phân trang",
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  label?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  if (totalItems <= pageSize) return null;
  const current = Math.min(Math.max(1, page), totalPages);
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(totalItems, current * pageSize);

  return (
    <nav
      aria-label={label}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
        marginTop: 12,
      }}
    >
      <span className="tb-muted" style={{ fontSize: 13 }}>
        Hiển thị <strong className="tb-num">{from}–{to}</strong> / <strong className="tb-num">{totalItems}</strong>
      </span>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <Button
          size="table"
          variant="secondary"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
        >
          Trang trước
        </Button>
        <span className="tb-num" style={{ fontSize: 13 }}>
          Trang {current} / {totalPages}
        </span>
        <Button
          size="table"
          variant="secondary"
          disabled={current >= totalPages}
          onClick={() => onPageChange(current + 1)}
        >
          Trang sau
        </Button>
      </div>
    </nav>
  );
}
