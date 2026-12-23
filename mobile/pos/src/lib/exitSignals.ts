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

export interface ExitSignalMonitorDeps {
  /** Có mạng và tuyến bật APP. */
  canPoll: () => boolean;
  fetch: () => Promise<PosExitSignalItem[]>;
  fallbackStopName: () => string | null;
  /** Đang hiện kết quả quét thì hoãn âm. */
  resultShowing: () => boolean;
  beep: () => void;
  onBanner: (banner: ExitBannerState | null) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

/**
 * Theo dõi tín hiệu của một chuyến; đổi chuyến thì `dispose` rồi tạo cái mới.
 * Hẹn giờ ẩn dải tách khỏi việc hỏi, nên mất mạng vẫn ẩn đúng hạn.
 */
export function createExitSignalMonitor(deps: ExitSignalMonitorDeps) {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let feed = createExitSignalFeed();
  let timer: unknown;
  let busy = false;
  let deferred = false;
  let disposed = false;

  return {
    /** Lượt trước chưa xong thì bỏ lượt này. */
    async poll(): Promise<void> {
      if (busy || disposed || !deps.canPoll()) return;
      busy = true;
      try {
        const items = await deps.fetch();
        if (disposed) return;
        const at = now();
        const out = ingestExitSignals(feed, items, at, deps.fallbackStopName());
        feed = out.state;
        if (out.added && feed.banner) {
          deps.onBanner(feed.banner);
          clearTimer(timer);
          timer = setTimer(() => {
            feed = { ...feed, banner: null };
            deps.onBanner(null);
          }, feed.banner.expiresAt - at);
        }
        if (out.shouldBeep) {
          if (deps.resultShowing()) deferred = true;
          else deps.beep();
        }
      } catch {
        // Lỗi mạng thì bỏ lần đó
      } finally {
        busy = false;
      }
    },
    /** Vừa đóng kết quả quét: phát âm đang hoãn, đúng một lần. */
    resultClosed(): void {
      if (!deferred || disposed) return;
      deferred = false;
      deps.beep();
    },
    dispose(): void {
      disposed = true;
      clearTimer(timer);
      deps.onBanner(null);
    },
  };
}
