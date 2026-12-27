const pending = new Map<string, string>();

/** Lưu thông báo một lần trong bộ nhớ cho trang đích khi chuyển trang. */
export function setFlash(path: string, message: string): void {
  pending.set(path, message);
}

/** Chỉ đọc, gọi được khi đang vẽ (React có thể vẽ hai lần); xóa bằng clearFlash trong effect. */
export function peekFlash(path: string): string | null {
  return pending.get(path) ?? null;
}

export function clearFlash(path: string): void {
  pending.delete(path);
}
