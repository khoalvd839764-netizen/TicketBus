import { serial } from "./kv";

/**
 * Android chỉ hiện một hộp thoại quyền tại một thời điểm và lặng lẽ từ chối cái thứ hai.
 * Camera và vị trí cùng cần khi vào màn quét, nên mọi lần xin quyền xếp hàng ở đây.
 */
export const askPermission = serial();

/**
 * Chỉ mở hộp thoại khi chưa có quyền. Quyền đã có mà vẫn xin thì Android mới trả lời ngay,
 * không mở hộp thoại, còn React Native chờ hộp thoại đóng nên lời gọi treo mãi.
 */
export async function askIfNeeded<T extends { granted: boolean }>(get: () => Promise<T>, ask: () => Promise<T>): Promise<T> {
  const current = await get();
  return current.granted ? current : ask();
}
