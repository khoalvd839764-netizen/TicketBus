/**
 * Chỉ mở hộp thoại khi chưa có quyền. Quyền đã có mà vẫn xin thì Android mới trả lời ngay,
 * không mở hộp thoại, còn React Native chờ hộp thoại đóng nên lời gọi treo mãi.
 */
export async function askIfNeeded<T extends { granted: boolean }>(get: () => Promise<T>, ask: () => Promise<T>): Promise<T> {
  const current = await get();
  return current.granted ? current : ask();
}
