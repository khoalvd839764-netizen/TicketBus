const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

/** Lọc theo số tuyến hoặc tên, không cần dấu; khớp đúng số lên đầu. Chưa gõ gì thì tuyến đang chọn lên đầu. */
export function filterRoutes<T extends { id: string; ref: string; name: string }>(routes: T[], query: string, selectedId: string | null): T[] {
  const q = plain(query);
  if (!q) return [...routes].sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId));
  const rank = (r: T) => {
    const ref = plain(r.ref);
    if (ref === q || ref === `0${q}`) return 0;
    if (ref.startsWith(q)) return 1;
    return ref.includes(q) || plain(r.name).includes(q) ? 2 : 3;
  };
  return routes
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k < 3)
    .sort((a, b) => a.k - b.k)
    .map((x) => x.r);
}
