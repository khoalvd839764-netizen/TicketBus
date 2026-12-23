/** Chọn mã trong khung ngắm: hai mã cùng lúc thì không đọc, để không trừ nhầm người đứng cạnh. */
import { mapCorners, type Point, type Size } from "./track";

/** Lề của khung ngắm so với khung camera. */
export const FRAME = { top: 32, bottom: 96, left: 48, right: 48 } as const;
/** Sau khi thấy nhiều mã, giữ trạng thái này một lúc: khung hình kế có thể chỉ nhận ra một trong hai. */
const HOLD_MANY_MS = 800;

export interface AimCode {
  value?: string;
  corners?: Point[];
}

export interface Aim {
  /** Mã được đọc; null = không đọc. */
  value: string | null;
  /** Góc mã được chọn, theo tọa độ khung xem. */
  corners: Point[] | null;
  many: boolean;
  /** Thấy một mã nhưng lệch khỏi tâm khung ngắm. */
  off: boolean;
}

function covers(corners: Point[], x: number, y: number, slackX: number, slackY: number): boolean {
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return x >= Math.min(...xs) - slackX && x <= Math.max(...xs) + slackX && y >= Math.min(...ys) - slackY && y <= Math.max(...ys) + slackY;
}

export type Frame = { top: number; bottom: number; left: number; right: number };

/** Mã vé được lệch tâm thêm từng này so với bề ngang, bề cao khung ngắm. */
const CENTER_SLACK = 0.1;

/** QR trên CCCD ("số|số cũ|họ tên|ngày sinh|..."): mã nhỏ, không trừ tiền. */
export const isCccdCode = (value: string) => /^\d{12}\|/.test(value) && value.split("|").length >= 4;

export function createAimer(frame: Frame = FRAME) {
  let manyAt = -Infinity;
  return (codes: AimCode[], image: Size, view: Size, portrait: boolean, now: number = Date.now()): Aim => {
    const seen: Array<{ value: string; corners: Point[] | null }> = [];
    let blind = false;
    for (const code of codes) {
      if (!code.value) continue;
      const corners = code.corners?.length === 4 ? mapCorners(code.corners, image, view, portrait) : [];
      if (!corners.length) {
        blind = true;
        seen.push({ value: code.value, corners: null });
        continue;
      }
      const x = corners.reduce((s, p) => s + p.x, 0) / 4;
      const y = corners.reduce((s, p) => s + p.y, 0) / 4;
      if (x >= frame.left && x <= view.width - frame.right && y >= frame.top && y <= view.height - frame.bottom) {
        seen.push({ value: code.value, corners });
      }
    }
    // Có mã không rõ vị trí thì tính mọi mã trong khung hình.
    const values = new Set((blind ? codes : seen).map((c) => c.value).filter(Boolean));
    if (values.size > 1) manyAt = now;
    if (now - manyAt < HOLD_MANY_MS) return { value: null, corners: null, many: true, off: false };
    // Mã bên cạnh có thể đang mờ nên máy không báo là có hai mã: chỉ nhận mã nằm đè lên tâm khung ngắm.
    const cx = (frame.left + view.width - frame.right) / 2;
    const cy = (frame.top + view.height - frame.bottom) / 2;
    // CCCD không trừ tiền nên nhận ở mọi chỗ trong khung.
    const slackX = (view.width - frame.left - frame.right) * CENTER_SLACK;
    const slackY = (view.height - frame.top - frame.bottom) * CENTER_SLACK;
    const onCenter = seen.find((c) => !c.corners || isCccdCode(c.value) || covers(c.corners, cx, cy, slackX, slackY));
    return { value: onCenter?.value ?? null, corners: onCenter?.corners ?? null, many: false, off: !onCenter && seen.length > 0 };
  };
}

/** Mã hẹp hơn tỷ lệ này của khung xem mà chưa giải được thì coi là quá nhỏ (chỉnh khi đo trên máy thật). */
const SMALL_CODE_RATIO = 0.35;

/** Máy thấy mã (có góc) nhưng chưa giải được vì mã còn nhỏ. Thư viện không báo góc thì luôn false. */
export function unreadSmallCode(codes: AimCode[], image: Size, view: Size, portrait: boolean): boolean {
  if (codes.some((c) => c.value)) return false;
  return codes.some((code) => {
    if (code.corners?.length !== 4) return false;
    const xs = mapCorners(code.corners, image, view, portrait).map((p) => p.x);
    return xs.length === 4 && Math.max(...xs) - Math.min(...xs) < view.width * SMALL_CODE_RATIO;
  });
}
