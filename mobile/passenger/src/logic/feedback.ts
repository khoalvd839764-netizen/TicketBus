import type { FeedbackKind } from "@ticketbus/api-client";

export const FEEDBACK_KINDS: Array<{ value: FeedbackKind; label: string }> = [
  { value: "ATTITUDE", label: "Thái độ phục vụ" },
  { value: "SKIPPED_STOP", label: "Xe bỏ trạm" },
  { value: "LOST_ITEM", label: "Để quên đồ" },
  { value: "OTHER", label: "Khác" },
];

const two = (n: number) => String(n).padStart(2, "0");

export const dayText = (d: Date) => `${two(d.getDate())}/${two(d.getMonth() + 1)}`;
export const timeText = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;

/** "24/12" và "07:30" theo giờ máy; ngày lớn hơn hôm nay là của năm trước. null = sai dạng. */
export function occurredAt(day: string, time: string, now = new Date()): Date | null {
  const d = /^(\d{1,2})\/(\d{1,2})$/.exec(day.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [date, month, hour, minute] = [Number(d[1]), Number(d[2]), Number(t[1]), Number(t[2])];
  if (hour > 23 || minute > 59) return null;
  const build = (year: number) => new Date(year, month - 1, date, hour, minute);
  let at = build(now.getFullYear());
  if (at.getTime() > now.getTime()) at = build(now.getFullYear() - 1);
  return at.getMonth() === month - 1 && at.getDate() === date ? at : null;
}
