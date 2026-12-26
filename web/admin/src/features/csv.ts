/** Ô bắt đầu bằng = + - @ (hoặc tab, xuống dòng) bị bảng tính chạy như công thức: chèn dấu nháy. */
const csvCell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;

/** CSV có BOM để Excel đọc đúng tiếng Việt. */
export const toCsv = (rows: string[][]) => "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n");

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const downloadCsv = (rows: string[][], filename: string) =>
  downloadBlob(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8;" }), filename);
