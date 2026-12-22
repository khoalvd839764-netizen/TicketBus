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
}: {
  columns: Column<T>[];
  rows: T[];
  rowClassName?: (row: T) => string;
  caption: string;
}) {
  return (
    <div className="tb-table-wrap">
      <table className="tb-table">
        <caption className="tb-sr-only">{caption}</caption>
        <colgroup>
          {columns.map((col) => (
            <col
              key={col.key}
              style={col.width ? { width: `${(col.width / 1120) * 100}%` } : undefined}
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
            <tr key={row.id} className={rowClassName?.(row)}>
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
