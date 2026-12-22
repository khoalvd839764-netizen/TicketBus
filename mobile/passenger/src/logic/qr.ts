/** Mã tạm của bản đầu; ký bằng khóa trong máy làm ở bước sau. */
export const qrPayload = (userId: string, atMs: number) => `DEVQR:${userId}:${Math.floor(atMs / 1000)}`;

/** Số giây còn lại của mã; 0 nghĩa là phải đổi (kể cả khi đồng hồ bị chỉnh lùi). */
export function qrSecondsLeft(madeAt: number, refreshSec: number, now: number): number {
  const age = now - madeAt;
  if (age < 0 || age >= refreshSec * 1000) return 0;
  return Math.ceil((refreshSec * 1000 - age) / 1000);
}

/** Server từ chối mã lệch quá 90 giây, nên đồng hồ lệch cỡ đó phải nhắc. */
export const clockIsOff = (serverTime: string, now: number) => Math.abs(Date.parse(serverTime) - now) > 90_000;
