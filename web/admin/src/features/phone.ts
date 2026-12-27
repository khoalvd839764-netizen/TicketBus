/** Chuẩn hóa số điện thoại Việt Nam (bỏ khoảng trắng, gạch nối, +84 thành 0). */
export function normalizePhone(raw: string): string {
  let cleaned = raw.trim().replace(/[\s-]+/g, "");
  if (cleaned.startsWith("+84")) cleaned = `0${cleaned.slice(3)}`;
  return cleaned;
}

export function isValidVnPhone(raw: string): boolean {
  return /^0\d{9}$/.test(normalizePhone(raw));
}

/** Trả câu lỗi ngay dưới ô nhập khi người dùng đã nhập nhưng chưa đúng 10 chữ số bắt đầu bằng 0. */
export function phoneValidationError(raw: string): string | null {
  if (!raw.trim()) return null;
  return isValidVnPhone(raw) ? null : "Số điện thoại phải gồm 10 chữ số, bắt đầu bằng số 0.";
}
