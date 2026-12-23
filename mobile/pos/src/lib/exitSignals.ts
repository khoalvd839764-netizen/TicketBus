/**
 * Gom nhóm và bỏ trùng tín hiệu khách bấm xuống xe trên POS (docs/04-functions/exit-confirm.md).
 * Không phụ thuộc React Native để test được bằng node:test.
 */
import type { PosExitSignalItem } from "@ticketbus/api-client";

export const EXIT_POLL_MS = 3000;
export const EXIT_BATCH_WINDOW_MS = 3000;
export const EXIT_BANNER_MS = 8000;

export interface ExitBannerState {
  count: number;
  stopName: string | null;
  shownAt: number;
  expiresAt: number;
}

export interface ExitSignalFeedState {
  seenIds: Set<string>;
  banner: ExitBannerState | null;
  lastBeepAt: number | null;
}

export function createExitSignalFeed(): ExitSignalFeedState {
  return { seenIds: new Set<string>(), banner: null, lastBeepAt: null };
}

/**
 * Nhận danh sách tín hiệu từ GET /api/v1/pos/exit-signals:
 * - Bỏ trùng theo `id`
 * - Nếu nhiều khách bấm trong 3 giây: kêu một lần, cộng số người
 * - Hiện dải trong 8 giây
 */
export function ingestExitSignals(
  state: ExitSignalFeedState,
  items: PosExitSignalItem[],
  now: number,
  fallbackStopName: string | null,
): { state: ExitSignalFeedState; shouldBeep: boolean; added: number } {
  const seenIds = new Set(state.seenIds);
  const fresh: PosExitSignalItem[] = [];
  for (const item of items) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    fresh.push(item);
  }
  const activeBanner = state.banner && now < state.banner.expiresAt ? state.banner : null;
  if (fresh.length === 0) {
    return { state: { ...state, seenIds, banner: activeBanner }, shouldBeep: false, added: 0 };
  }

  const latestStop = [...fresh].reverse().find((i) => i.stop?.name)?.stop?.name ?? fallbackStopName;
  const inBatchWindow = state.lastBeepAt !== null && now - state.lastBeepAt < EXIT_BATCH_WINDOW_MS;
  const shouldBeep = !inBatchWindow;
  const banner: ExitBannerState = activeBanner
    ? {
        count: activeBanner.count + fresh.length,
        stopName: latestStop ?? activeBanner.stopName,
        shownAt: activeBanner.shownAt,
        expiresAt: now + EXIT_BANNER_MS,
      }
    : {
        count: fresh.length,
        stopName: latestStop,
        shownAt: now,
        expiresAt: now + EXIT_BANNER_MS,
      };
  return {
    state: {
      seenIds,
      banner,
      lastBeepAt: shouldBeep ? now : state.lastBeepAt,
    },
    shouldBeep,
    added: fresh.length,
  };
}

export function formatExitBanner(banner: ExitBannerState, fallbackStopName: string | null): string {
  const stop = banner.stopName ?? fallbackStopName;
  return stop ? `${banner.count} khách xuống · ${stop}` : `${banner.count} khách xuống`;
}
