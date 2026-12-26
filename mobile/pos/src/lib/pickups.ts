/** Khách báo xe đón ở các trạm phía trước (docs/04-functions/pickup-request.md). Chỉ có số khách và trạm. */
import type { PosPickupItem } from "@ticketbus/api-client";
import type { StopItem } from "./stops";

export type PickupStop = PosPickupItem;

export const PICKUP_POLL_MS = 5000;
/** Không hỏi được lâu hơn mức này thì ẩn: khách có thể đã lên xe khác. */
export const PICKUP_STALE_MS = 20_000;

/** Bỏ trạm đã qua và đếm lại số trạm theo vị trí hiện tại của POS, không chờ lần hỏi sau. */
export function pickupsAhead(items: PickupStop[], stops: StopItem[], currentSeq: number | null): PickupStop[] {
  if (currentSeq === null) return items;
  return items
    .filter((p) => p.stop.seq >= currentSeq)
    .map((p) => ({ ...p, stops_away: stops.filter((s) => s.seq > currentSeq && s.seq <= p.stop.seq).length }))
    .sort((a, b) => a.stop.seq - b.stop.seq);
}

/** Tên trạm để cuối: dài thì bị cắt, còn số khách và khoảng cách luôn thấy. */
export function formatPickup(list: PickupStop[]): string | null {
  const first = list[0];
  if (!first) return null;
  const where = first.stops_away === 0 ? "trạm này" : first.stops_away === 1 ? "trạm kế" : `còn ${first.stops_away} trạm`;
  const more = list.length > 1 ? ` (+${list.length - 1} trạm)` : "";
  return `${first.waiting} khách chờ · ${where}${more} · ${first.stop.name}`;
}

export interface PickupMonitorDeps {
  /** Trạm POS đang ở; null khi mất mạng hoặc chưa có danh sách trạm. */
  stopSeq: () => number | null;
  fetch: (stopSeq: number) => Promise<PickupStop[]>;
  onChange: (items: PickupStop[]) => void;
  now?: () => number;
}

export function createPickupMonitor(deps: PickupMonitorDeps) {
  const now = deps.now ?? Date.now;
  let busy = false;
  let disposed = false;
  let shown = "[]";
  let okAt = now();

  const show = (items: PickupStop[]) => {
    const key = JSON.stringify(items);
    if (key === shown) return;
    shown = key;
    deps.onChange(items);
  };
  const hideIfStale = () => {
    if (now() - okAt >= PICKUP_STALE_MS) show([]);
  };

  return {
    async poll(): Promise<void> {
      if (disposed) return;
      hideIfStale();
      const seq = deps.stopSeq();
      if (busy || seq === null) return;
      busy = true;
      try {
        const items = await deps.fetch(seq);
        if (disposed) return;
        okAt = now();
        show(items);
      } catch {
        // Lỗi mạng thì bỏ lần đó, quá hạn sẽ tự ẩn
      } finally {
        busy = false;
      }
    },
    dispose(): void {
      disposed = true;
      deps.onChange([]);
    },
  };
}
