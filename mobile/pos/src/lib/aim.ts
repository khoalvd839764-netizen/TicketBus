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

function covers(corners: Point[], x: number, y: number): boolean {
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys);
}

export function createAimer() {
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
      if (x >= FRAME.left && x <= view.width - FRAME.right && y >= FRAME.top && y <= view.height - FRAME.bottom) {
        seen.push({ value: code.value, corners });
      }
    }
    // Có mã không rõ vị trí thì tính mọi mã trong khung hình.
    const values = new Set((blind ? codes : seen).map((c) => c.value).filter(Boolean));
    if (values.size > 1) manyAt = now;
    if (now - manyAt < HOLD_MANY_MS) return { value: null, corners: null, many: true, off: false };
    // Mã bên cạnh có thể đang mờ nên máy không báo là có hai mã: chỉ nhận mã nằm đè lên tâm khung ngắm.
    const cx = (FRAME.left + view.width - FRAME.right) / 2;
    const cy = (FRAME.top + view.height - FRAME.bottom) / 2;
    const onCenter = seen.find((c) => !c.corners || covers(c.corners, cx, cy));
    return { value: onCenter?.value ?? null, corners: onCenter?.corners ?? null, many: false, off: !onCenter && seen.length > 0 };
  };
}
