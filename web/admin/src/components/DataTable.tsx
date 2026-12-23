import React from "react";

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right";
  /** Bề rộng theo khung Figma (px trên nội dung 1120), đổi ra phần trăm. */
  width?: number;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  rowClassName,
  caption,
  onRowClick,
  className = "",
  base = 1120,
}: {
  columns: Column<T>[];
  rows: T[];
  rowClassName?: (row: T) => string;
  caption: string;
  /** Bấm cả hàng; bàn phím dùng nút đặt trong hàng. */
  onRowClick?: (row: T) => void;
  className?: string;
  /** Tổng bề rộng mà `width` của các cột quy chiếu. */
  base?: number;
}) {
  return (
    <div className="tb-table-wrap">
      <table className={`tb-table ${className}`}>
        <caption className="tb-sr-only">{caption}</caption>
        <colgroup>
          {columns.map((col) => (
            <col
              key={col.key}
              style={col.width ? { width: `${(col.width / base) * 100}%` } : undefined}
            />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={col.align === "right" ? "tb-right" : undefined}
              >
                {col.header || <span className="tb-sr-only">Thao tác</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className={rowClassName?.(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((col) => (
                <td key={col.key} className={col.align === "right" ? "tb-right" : undefined}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
