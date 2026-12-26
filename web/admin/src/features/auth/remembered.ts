/** Dấu hiệu "trình duyệt này đang có phiên". Không chứa token; token nằm trong cookie HttpOnly. */
const KEY = "tb_admin_session";

export interface Remembered {
  /** Đã qua màn xác nhận phiên. */
  confirmed: boolean;
  /** "HH:mm" lúc đăng nhập. */
  time: string;
}

export function readRemembered(): Remembered | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Remembered | null;
    return v && typeof v.time === "string"
      ? { confirmed: v.confirmed === true, time: v.time }
      : null;
  } catch {
    return null; // trình duyệt chặn lưu trữ hoặc dữ liệu hỏng: như chưa đăng nhập
  }
}

export function writeRemembered(v: Remembered | null): void {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify({ confirmed: v.confirmed, time: v.time }));
    else localStorage.removeItem(KEY);
  } catch {
    // Bỏ qua: chỉ mất tiện ích giữ phiên
  }
}
