/** Phần tính toán thuần của các màn tổng quan, đối soát, thẻ, nghi vấn, báo cáo. */
import type { BlockedItem, ScanEvidence, ScanMethod, SettledShift } from "@ticketbus/api-client";
import { formatMoney, formatVnDate } from "./format";

export const BLOCK_REASON: Record<BlockedItem["reason"], string> = {
  LOST: "Khách báo mất",
  DEBT: "Nợ",
  SUSPECTED_CLONE: "Nghi sao chép",
  RETURNED: "Đã trả thẻ",
  REPLACED: "Đã đổi thẻ",
  LOCKED_BY_OWNER: "Phụ huynh khóa",
};

export const SCAN_METHOD: Record<ScanMethod, string> = {
  QR: "QR",
  NFC: "Thẻ",
  CCCD: "CCCD",
  CASH: "Vé lẻ",
  MANUAL_FREE: "Miễn vé",
  APP_GPS: "App (GPS)",
  COMPANION: "Đi kèm",
  CHILD_QR: "QR trẻ em",
};

/** Đủ các giờ liền nhau từ giờ đầu tới giờ cuối có khách. */
export function fillHours(rows: Array<{ hour: number; rides: number }>) {
  if (!rows.length) return [];
  const byHour = new Map(rows.map((r) => [r.hour, r.rides]));
  const first = Math.min(...byHour.keys());
  const last = Math.max(...byHour.keys());
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    hour: first + i,
    rides: byHour.get(first + i) ?? 0,
  }));
}

export type EvidenceGroup = ScanEvidence & { id: string; seqLabel: string };

/** Các số thứ tự thiếu liền nhau gộp thành một dòng "22 - 24". */
export function mergeMissing(scans: ScanEvidence[]): EvidenceGroup[] {
  const out: Array<EvidenceGroup & { from: number | null; to: number | null }> = [];
  scans.forEach((s, i) => {
    const prev = out[out.length - 1];
    const seq = s.device_seq;
    if (s.missing && prev?.missing && seq !== null && prev.to !== null && seq === prev.to + 1) {
      prev.to = seq;
      prev.seqLabel = `${prev.from} - ${seq}`;
      return;
    }
    out.push({
      ...s,
      id: s.scan_id ?? `seq-${seq ?? "x"}-${i}`,
      seqLabel: seq === null ? "—" : String(seq),
      from: seq,
      to: seq,
    });
  });
  return out;
}

/** Ca chưa xử lý lên trước, giữ nguyên thứ tự trong mỗi nhóm. */
export function unresolvedFirst<T extends { resolution: unknown }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(!!a.resolution) - Number(!!b.resolution));
}

export function diffHeadline(
  s: Pick<SettledShift, "difference" | "force_closed" | "status">,
): string {
  if (s.difference < 0) return `Thiếu ${formatMoney(-s.difference)}`;
  if (s.difference > 0) return `Thừa ${formatMoney(s.difference)}`;
  if (s.force_closed) return "Khớp (đóng cưỡng bức)";
  // Khớp tiền mà vẫn phải xem lại: máy đứt chuỗi ghi.
  return s.status === "DISCREPANCY" ? "Khớp tiền, máy đang bị nghi vấn" : "Khớp đủ tiền";
}

/** Tiêu đề, phụ đề báo cáo: từ đầu tháng tới hôm nay thì gọi theo tháng. */
export function reportHeading(from: string, to: string, today: string, scope: string) {
  if (from === `${today.slice(0, 8)}01` && to === today) {
    const [y, m, d] = today.split("-");
    return { title: `Báo cáo tháng ${m}/${y}`, subtitle: `${scope}, đến ${d}/${m}` };
  }
  const range = from === to ? formatVnDate(from) : `${formatVnDate(from)} - ${formatVnDate(to)}`;
  return { title: `Báo cáo ${range}`, subtitle: scope };
}

/** Server ghi "Tuyến 150"; biển số tuyến chỉ cần số. */
export const routeRefOf = (label: string) => label.replace(/^Tuyến\s+/, "");
