import { CHILD_QR_PREFIX } from "./childQr";

export type ScannedCode =
  | { type: "CCCD"; number: string; birthYear: number; birthMonth: number; birthDay: number }
  | { type: "CHILD"; qr: string }
  | { type: "TICKET"; qr: string };

/** QR CCCD: chuỗi ngăn bằng "|", trường 1 là 12 số, trường 4 là ngày sinh ddMMyyyy. */
export function classifyCode(raw: string): ScannedCode {
  const text = raw.trim();
  const f = text.split("|");
  if (f.length >= 4 && /^\d{12}$/.test(f[0]) && /^\d{8}$/.test(f[3])) {
    const day = Number(f[3].slice(0, 2));
    const month = Number(f[3].slice(2, 4));
    const year = Number(f[3].slice(4));
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 1900) {
      return { type: "CCCD", number: f[0], birthYear: year, birthMonth: month, birthDay: day };
    }
  }
  // Mã QR in của trẻ em (moc-2-3.md); giữ nguyên chuỗi vì Base45 có dấu cách.
  if (raw.startsWith(CHILD_QR_PREFIX)) return { type: "CHILD", qr: raw };
  // Giữ nguyên chuỗi: Base45 có dấu cách, cắt đuôi là hỏng mã thật.
  return { type: "TICKET", qr: raw };
}

/**
 * Chặn một mã đưa trước camera nhiều khung hình: cùng chuỗi chỉ nhận lại sau khi vắng `windowMs`.
 * `busy`: đang xử lý hoặc đang hiện kết quả, chỉ ghi nhớ mã cũ còn trong khung, không nhận mã mới.
 */
export function createScanGate(windowMs = 5000) {
  const seen = new Map<string, number>();
  return (raw: string, now: number = Date.now(), busy = false): boolean => {
    const last = seen.get(raw);
    for (const [k, t] of seen) if (now - t > windowMs) seen.delete(k);
    if (busy && last === undefined) return false;
    seen.set(raw, now);
    return !busy && (last === undefined || now - last > windowMs);
  };
}
