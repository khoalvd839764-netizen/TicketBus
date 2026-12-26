/** Bán nhiều vé hoặc thêm nhiều trẻ: mỗi người một sự kiện, nhớ cái đã ghi để không thu hai lần. */

const NOTES = [10000, 20000, 50000, 100000, 200000, 500000];

/** Tối đa 4 mệnh giá gợi ý lớn hơn số phải thu. */
export function cashSuggestions(total: number): number[] {
  const bigger = NOTES.filter((n) => n > total);
  for (let n = NOTES[NOTES.length - 1]; bigger.length < 4; n += NOTES[NOTES.length - 1]) {
    if (n > total && !bigger.includes(n)) bigger.push(n);
  }
  return bigger.slice(0, 4);
}

/** `given = null`: khách đưa đủ, bỏ qua. */
export function changeFor(total: number, given: number | null): { ok: boolean; change: number; missing: number } {
  if (given === null) return { ok: true, change: 0, missing: 0 };
  return given >= total ? { ok: true, change: given - total, missing: 0 } : { ok: false, change: 0, missing: total - given };
}

export const receiptNo = (routeRef: string, n: number) => `${routeRef}-${String(n).padStart(4, "0")}`;

export interface SaleItem {
  eventId: string;
  receipt: string;
  done: boolean;
  at: number;
}

export interface SalePlan {
  tripId: string;
  qty: number;
  price: number;
  given: number | null;
  items: SaleItem[];
}

export const soldCount = (plan: SalePlan) => plan.items.filter((i) => i.done).length;

/**
 * Ghi phần còn thiếu. Vé được cấp event_id và số biên lai trước khi ghi, nên lỡ lỗi giữa chừng
 * thì lần sau gửi lại đúng event_id đó (server không tính hai lần).
 */
export async function sellRemaining(
  plan: SalePlan,
  deps: {
    newItem: () => Promise<Pick<SaleItem, "eventId" | "receipt">>;
    record: (item: SaleItem) => Promise<"recorded" | "rejected">;
    save: (plan: SalePlan) => Promise<void>;
    now?: () => number;
  },
): Promise<{ plan: SalePlan; rejected: boolean }> {
  const now = deps.now ?? Date.now;
  for (let i = 0; i < plan.qty; i += 1) {
    if (plan.items[i]?.done) continue;
    if (!plan.items[i]) {
      plan.items[i] = { ...(await deps.newItem()), done: false, at: now() };
      await deps.save(plan);
    }
    if ((await deps.record(plan.items[i])) === "rejected") {
      // Server không nhận: bỏ vé này, lần sau cấp mã mới.
      plan.items.splice(i, 1);
      await deps.save(plan);
      return { plan, rejected: true };
    }
    plan.items[i].done = true;
    await deps.save(plan);
  }
  return { plan, rejected: false };
}
