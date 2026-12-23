/** Server đã trả lời dứt khoát chưa: mất mạng, quá giờ, hết phiên, quá tải hay lỗi máy chủ thì chưa. */
export function isFinalError(err: unknown): boolean {
  const status = (err as { problem?: { status?: number } } | null)?.problem?.status;
  if (typeof status !== "number") return false;
  return status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
}
