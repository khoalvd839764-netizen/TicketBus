import { formatTime } from "./format";

const MINUTE_MS = 60_000;
export const EARLY_SHIFT_WARN_MS = 60 * MINUTE_MS;

export interface ShiftTimingInfo {
  /** Câu ngắn hiện trên thẻ ca khi chưa tới giờ hoặc đã qua giờ. */
  statusText: string | null;
  /** Các lý do cần hỏi xác nhận trước khi mở ca. */
  reasons: string[];
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / MINUTE_MS));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} giờ ${minutes} phút`;
  if (hours > 0) return `${hours} giờ`;
  return `${minutes} phút`;
}

export function getShiftTiming(
  startAt: string | number,
  endAt: string | number,
  nowMs: number,
  refReady: boolean,
): ShiftTimingInfo {
  const startMs = typeof startAt === "number" ? startAt : Date.parse(startAt);
  const endMs = typeof endAt === "number" ? endAt : Date.parse(endAt);
  const reasons: string[] = [];
  let statusText: string | null = null;

  if (Number.isFinite(startMs) && nowMs < startMs) {
    const diff = startMs - nowMs;
    statusText = `Còn ${formatDuration(diff)} mới tới ca`;
    if (diff > EARLY_SHIFT_WARN_MS) {
      reasons.push(`Ca bắt đầu lúc ${formatTime(startMs)} (${statusText.toLowerCase()}).`);
    }
  } else if (Number.isFinite(endMs) && nowMs > endMs) {
    statusText = `Ca đã hết giờ lúc ${formatTime(endMs)}`;
    reasons.push(`${statusText}.`);
  }

  if (!refReady) {
    reasons.push("Dữ liệu để chạy khi mất mạng chưa tải xong.");
  }

  return { statusText, reasons };
}
