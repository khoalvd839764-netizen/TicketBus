/** Nối trang sau, bỏ dòng trùng khi dữ liệu mới chen vào giữa hai lần tải. */
export function mergePage<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const seen = new Set(prev.map((x) => x.id));
  return prev.concat(next.filter((x) => !seen.has(x.id)));
}
